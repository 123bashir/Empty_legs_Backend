import express from 'express';
import pool from '../db/index.js';
import { protect } from '../middleware/authMiddleware.js';
import { sendCharterRequestEmail } from '../utils/emailService.js';

const router = express.Router();

router.post('/', async (req, res) => {
  const {
    user_id,
    full_name,
    email,
    phone,
    company,
    origin_location,
    destination_location,
    departure_date,
    return_date,
    passenger_count,
    preferred_aircraft_category,
    budget,
    additional_notes
  } = req.body;

  try {
    const [result] = await pool.query(
      `INSERT INTO charter_requests 
      (user_id, full_name, email, phone, company, origin_location, destination_location, departure_date, return_date, passenger_count, preferred_aircraft_category, budget, additional_notes) 
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        user_id || null,
        full_name || 'Valued Client',
        email || null,
        phone || null,
        company || null,
        origin_location || 'Not Specified',
        destination_location || 'Not Specified',
        departure_date || null,
        return_date || null,
        passenger_count || 1,
        preferred_aircraft_category || 'No Preference',
        budget || null,
        additional_notes || null
      ]
    );

    const requestId = result.insertId;

    // Create Notification
    if (user_id) {
      await pool.query(
        `INSERT INTO notifications (user_id, title, message, type) 
         VALUES (?, ?, ?, 'BookingUpdate')`,
        [user_id, 'Charter Request Received', `We've received your request for a flight from ${origin_location || 'TBD'} to ${destination_location || 'TBD'}. Our team is working on your quote.`]
      );
    }

    // Send Acknowledgement Email
    if (email) {
      await sendCharterRequestEmail(email, {
        fullName: full_name,
        fromCity: origin_location || 'Requested Route',
        toCity: destination_location || 'Requested Route',
        date: departure_date ? new Date(departure_date).toLocaleDateString() : 'TBD'
      });
    }

    res.status(201).json({
      message: 'Charter request submitted successfully',
      requestId: requestId
    });
  } catch (error) {
    console.error('Charter Request Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
});

router.get('/', async (req, res) => {
  try {
    // 1. Fetch charter requests
    const [charters] = await pool.query('SELECT *, "charter" as type FROM charter_requests');

    // 2. Fetch empty leg bookings
    const [bookings] = await pool.query(`
      SELECT 
        b.*, 
        "empty_leg" as type,
        u.full_name as clientName,
        u.email as clientEmail,
        u.phone_number as clientPhone,
        COALESCE(b.from_city, da.city_name, 'Unknown') as fromCity, 
        COALESCE(b.to_city, aa.city_name, 'Unknown') as toCity,
        COALESCE(f.departure_window_start, b.booking_date) as departDate
      FROM bookings b
      LEFT JOIN users u ON b.user_id = u.id
      LEFT JOIN flights f ON b.flight_id = f.id
      LEFT JOIN airports da ON f.departure_airport_code = da.iata_code
      LEFT JOIN airports aa ON f.arrival_airport_code = aa.iata_code
    `);

    // 3. Format and merge
    const formattedCharters = charters.map(c => ({
      id: `charter-${c.id}`,
      type: 'charter',
      status: c.status.toLowerCase(),
      createdAt: c.created_at,
      clientName: c.full_name,
      clientEmail: c.email,
      clientPhone: c.phone,
      fromCity: c.origin_location,
      toCity: c.destination_location,
      departDate: c.departure_date ? new Date(c.departure_date).toLocaleDateString() : 'TBD',
      returnDate: c.return_date ? new Date(c.return_date).toLocaleDateString() : null,
      passengers: c.passenger_count,
      aircraftPref: c.preferred_aircraft_category,
      budget: c.budget,
      notes: c.additional_notes
    }));

    const formattedBookings = bookings.map(b => ({
      id: `empty-${b.id}`,
      type: 'empty_leg',
      status: b.status.toLowerCase(),
      createdAt: b.booking_date,
      clientName: b.clientName,
      clientEmail: b.clientEmail,
      clientPhone: b.clientPhone,
      fromCity: b.fromCity,
      toCity: b.toCity,
      departDate: new Date(b.departDate).toLocaleDateString(),
      passengers: 1,
      notes: b.special_requests
    }));

    const all = [...formattedCharters, ...formattedBookings].sort(
      (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
    );

    res.json(all);
  } catch (error) {
    console.error('Fetch All Bookings Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
});

router.get('/me', protect, async (req, res) => {
  const userId = req.user.id;
  
  try {
    // 1. Fetch charter requests
    const [charters] = await pool.query(
      'SELECT *, "charter" as type FROM charter_requests WHERE user_id = ?', 
      [userId]
    );

    // 2. Fetch flight bookings (empty legs)
    const [flightBookings] = await pool.query(`
      SELECT 
        b.*, 
        "empty_leg" as type,
        COALESCE(b.from_city, da.city_name, 'Unknown') as fromCity, 
        COALESCE(b.to_city, aa.city_name, 'Unknown') as toCity,
        COALESCE(f.departure_window_start, b.booking_date) as departDate
      FROM bookings b
      LEFT JOIN flights f ON b.flight_id = f.id
      LEFT JOIN airports da ON f.departure_airport_code = da.iata_code
      LEFT JOIN airports aa ON f.arrival_airport_code = aa.iata_code
      WHERE b.user_id = ?
    `, [userId]);

    // 3. Format and merge
    const formattedCharters = charters.map(c => ({
      id: `charter-${c.id}`,
      type: 'charter',
      status: c.status.toLowerCase(),
      createdAt: c.created_at,
      fromCity: c.origin_location,
      toCity: c.destination_location,
      departDate: c.departure_date ? new Date(c.departure_date).toLocaleDateString() : 'TBD',
      returnDate: c.return_date ? new Date(c.return_date).toLocaleDateString() : null,
      passengers: c.passenger_count,
      aircraftPref: c.preferred_aircraft_category,
      budget: c.budget,
      notes: c.additional_notes
    }));

    const formattedBookings = flightBookings.map(b => ({
      id: `empty-${b.id}`,
      type: 'empty_leg',
      status: b.status.toLowerCase(),
      createdAt: b.booking_date,
      fromCity: b.fromCity,
      toCity: b.toCity,
      departDate: new Date(b.departDate).toLocaleDateString(),
      passengers: 1, // Default or fetch from a passenger count column if exists
      notes: b.special_requests
    }));

    const all = [...formattedCharters, ...formattedBookings].sort(
      (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
    );

    res.json(all);
  } catch (error) {
    console.error('Fetch My Bookings Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
});

export default router;
