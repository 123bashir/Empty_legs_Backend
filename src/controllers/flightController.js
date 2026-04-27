import pool from '../db/index.js';
import { sendBookingInvoice } from '../utils/emailService.js';

export const searchFlights = async (req, res) => {
  const { from, to, scope, q } = req.query;

  try {
    let query = `
      SELECT 
        f.id,
        COALESCE(f.departure_airport_name, da.city_name, f.departure_airport_code) as fromCity,
        f.departure_airport_code as fromCode,
        COALESCE(f.arrival_airport_name, aa.city_name, f.arrival_airport_code) as toCity,
        f.arrival_airport_code as toCode,
        f.departure_window_start as dateISO,
        DATE_FORMAT(f.departure_window_start, '%b %d, %Y') as dateLabel,
        DATE_FORMAT(f.departure_window_end, '%b %d, %Y') as dateEndLabel,
        at.model_name as aircraft,
        at.capacity as seats,
        f.discount_percentage as discountPct,
        CAST(f.base_price * (1 - f.discount_percentage / 100) AS UNSIGNED) as estimatedPriceUsd,
        COALESCE(da.scope, 'Local') = 'International' as intl,
        'Departure' as flightType,
        'Empty Legs Flight' as operator,
        f.status
      FROM flights f
      LEFT JOIN airports da ON f.departure_airport_code = da.iata_code
      LEFT JOIN airports aa ON f.arrival_airport_code = aa.iata_code
      LEFT JOIN aircraft a ON f.aircraft_id = a.id
      LEFT JOIN aircraft_types at ON a.aircraft_type_id = at.id
      LEFT JOIN operator_profiles op ON a.operator_id = op.id
      LEFT JOIN users u_op ON op.user_id = u_op.id
      WHERE f.status = 'Available' AND (u_op.is_frozen IS NULL OR u_op.is_frozen = 0)
    `;

    const params = [];

    if (from) {
      query += ` AND (da.iata_code LIKE ? OR da.city_name LIKE ? OR da.airport_name LIKE ?)`;
      params.push(`%${from}%`, `%${from}%`, `%${from}%`);
    }

    if (to) {
      query += ` AND (aa.iata_code LIKE ? OR aa.city_name LIKE ? OR aa.airport_name LIKE ?)`;
      params.push(`%${to}%`, `%${to}%`, `%${to}%`);
    }

    if (scope && scope !== 'all') {
      query += ` AND da.scope = ?`;
      params.push(scope.charAt(0).toUpperCase() + scope.slice(1).toLowerCase());
    }

    if (q) {
      query += ` AND (
        da.city_name LIKE ? OR da.iata_code LIKE ? OR da.airport_name LIKE ? OR
        aa.city_name LIKE ? OR aa.iata_code LIKE ? OR aa.airport_name LIKE ? OR
        at.model_name LIKE ?
      )`;
      const searchQ = `%${q}%`;
      params.push(searchQ, searchQ, searchQ, searchQ, searchQ, searchQ, searchQ);
    }

    query += ` ORDER BY f.created_at DESC`;

    const [rows] = await pool.query(query, params);
    res.json(rows);
  } catch (error) {
    console.error('Search Flights Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
};

export const getAirports = async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM airports ORDER BY city_name ASC');
    res.json(rows);
  } catch (error) {
    console.error('Get Airports Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
};

export const getFlight = async (req, res) => {
  const { id } = req.params;

  try {
    const query = `
      SELECT 
        f.*,
        COALESCE(f.departure_airport_name, da.city_name, f.departure_airport_code) as fromCity,
        COALESCE(f.departure_airport_name, da.airport_name, 'Unknown Airport') as fromAirport,
        COALESCE(da.country, 'Unknown') as fromCountry,
        COALESCE(f.arrival_airport_name, aa.city_name, f.arrival_airport_code) as toCity,
        COALESCE(f.arrival_airport_name, aa.airport_name, 'Unknown Airport') as toAirport,
        COALESCE(f.country, aa.country, 'Unknown') as toCountry,
        at.model_name as aircraftName,
        at.category as aircraftTier,
        at.capacity as aircraftSeats,
        at.manufacturer as aircraftManufacturer
      FROM flights f
      LEFT JOIN airports da ON f.departure_airport_code = da.iata_code
      LEFT JOIN airports aa ON f.arrival_airport_code = aa.iata_code
      LEFT JOIN aircraft a ON f.aircraft_id = a.id
      LEFT JOIN aircraft_types at ON a.aircraft_type_id = at.id
      WHERE f.id = ?
    `;

    const [rows] = await pool.query(query, [id]);
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Flight not found' });
    }
    res.json(rows[0]);
  } catch (error) {
    console.error('Get Flight Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
};

export const createBooking = async (req, res) => {
  const { flight_id, total_price, special_requests } = req.body;
  const user = req.user;

  if (!user) {
    return res.status(401).json({ message: 'Authentication required to book a flight' });
  }

  try {
    // 1. Fetch flight details for the invoice/email
    const [flights] = await pool.query(`
      SELECT f.*, da.city_name as fromCity, aa.city_name as toCity 
      FROM flights f
      JOIN airports da ON f.departure_airport_code = da.iata_code
      JOIN airports aa ON f.arrival_airport_code = aa.iata_code
      WHERE f.id = ?
    `, [flight_id]);

    if (flights.length === 0) {
      return res.status(404).json({ message: 'Flight not found' });
    }

    const flight = flights[0];

    // 1.5 Fetch user details for email (JWT only has ID)
    const [users] = await pool.query('SELECT email, full_name FROM users WHERE id = ?', [user.id]);
    if (users.length === 0) {
      return res.status(404).json({ message: 'User not found' });
    }
    const dbUser = users[0];

    // 2. Create the booking
    const [result] = await pool.query(
      'INSERT INTO bookings (flight_id, user_id, total_price, status, special_requests, from_city, to_city) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [flight_id, user.id, total_price, 'Pending', special_requests, flight.fromCity, flight.toCity]
    );

    const bookingId = result.insertId;

    // 3. Create an invoice record
    const invoiceNumber = `INV-${Date.now()}-${bookingId}`;
    await pool.query(
      `INSERT INTO quotes_invoices (booking_id, user_id, type, amount, currency, status) 
       VALUES (?, ?, ?, ?, ?, ?)`,
      [bookingId, user.id, 'Invoice', total_price, 'NGN', 'Pending']
    );

    // 4. Send invoice email
    try {
      await sendBookingInvoice(dbUser.email, {
        id: bookingId,
        fullName: dbUser.full_name,
        email: dbUser.email,
        fromCity: flight.fromCity,
        toCity: flight.toCity,
        date: new Date(flight.departure_window_start).toLocaleDateString(),
        price: total_price
      });
    } catch (emailErr) {
      console.error('Failed to send booking invoice email:', emailErr);
    }

    // 5. Create Notification
    await pool.query(
      `INSERT INTO notifications (user_id, title, message, type) 
       VALUES (?, ?, ?, 'BookingUpdate')`,
      [user.id, 'Booking Request Received', `Your booking request for ${flight.fromCity} to ${flight.toCity} has been received and is pending review.`]
    );

    res.status(201).json({
      message: 'Booking request sent successfully. An invoice has been sent to your email.',
      bookingId: bookingId
    });
  } catch (error) {
    console.error('Create Booking Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
};
