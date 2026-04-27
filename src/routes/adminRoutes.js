import express from 'express';
import bcrypt from 'bcryptjs';
import { nanoid } from 'nanoid';
import pool from '../db/index.js';
import { protect, adminOnly } from '../middleware/authMiddleware.js';
import { sendQuoteEmail, sendFreezeNotification, sendRouteMatchEmail, sendBulkCustomEmail } from '../utils/emailService.js';

const router = express.Router();

// Apply admin protection to all routes in this file
router.use(protect);
router.use(adminOnly);

// Get Dashboard Stats
router.get('/stats', async (req, res) => {
  try {
    // Count all clients
    const [[{ total_clients }]] = await pool.query("SELECT COUNT(*) as total_clients FROM users WHERE role = 'Client'");

    // Count all flights
    const [[{ total_flights }]] = await pool.query("SELECT COUNT(*) as total_flights FROM flights");

    // Count active flights (status Available or Confirmed)
    const [[{ active_flights }]] = await pool.query("SELECT COUNT(*) as active_flights FROM flights WHERE status IN ('Available', 'Confirmed')");

    // Count all bookings
    const [[{ total_bookings }]] = await pool.query("SELECT COUNT(*) as total_bookings FROM bookings");

    // Count today's flights based on created_at
    const [[{ todays_flights }]] = await pool.query("SELECT COUNT(*) as todays_flights FROM bookings WHERE DATE(created_at) = CURDATE()");

    // Count new charter requests
    let pending_requests = 0;
    try {
      const [[row]] = await pool.query("SELECT COUNT(*) as cnt FROM charter_requests WHERE status = 'New'");
      pending_requests = row.cnt;
    } catch (_) { /* charter_requests table may not exist */ }

    // Booking status distribution
    const [statusDist] = await pool.query("SELECT status, COUNT(*) as count FROM bookings GROUP BY status");

    // Recent bookings
    const [recent] = await pool.query(`
      SELECT b.id, b.status, u.full_name as client_name, b.from_city as origin, b.to_city as destination, b.created_at
      FROM bookings b
      JOIN users u ON b.user_id = u.id
      ORDER BY b.created_at DESC LIMIT 5
    `);

    // Weekly flight trend (last 7 days by departure date)
    const [trend] = await pool.query(`
      SELECT DATE_FORMAT(departure_window_start, '%a') as date, COUNT(*) as count
      FROM flights
      WHERE departure_window_start >= DATE_SUB(NOW(), INTERVAL 7 DAY)
      GROUP BY DATE(departure_window_start), DATE_FORMAT(departure_window_start, '%a')
      ORDER BY DATE(departure_window_start) ASC
      LIMIT 7
    `);

    const jobsTrend = trend.length > 0 ? trend : [
      { date: 'Mon', count: 0 }, { date: 'Tue', count: 0 }, { date: 'Wed', count: 0 },
      { date: 'Thu', count: 0 }, { date: 'Fri', count: 0 }, { date: 'Sat', count: 0 }, { date: 'Sun', count: 0 }
    ];

    res.json({
      success: true,
      stats: {
        total_riders: total_flights,
        total_customers: total_clients,
        active_riders: active_flights,
        active_deliveries: total_bookings,
        todays_jobs: todays_flights,
        pending_transactions: pending_requests,
        jobs_trend: jobsTrend,
        deliveries_by_status: statusDist.length ? statusDist : [
          { status: 'Pending', count: 0 }
        ],
        recent_deliveries: recent.map(r => ({
          id: r.id,
          status: r.status,
          capacity: r.capacity,
          recipient_name: r.client_name,
          Customer: { name: r.client_name },
          Rider: { name: 'N/A' },
          pickup_location: `${r.origin || ''} -> ${r.destination || ''}`
        }))
      }
    });
  } catch (error) {
    console.error('Fetch Admin Stats Error:', error);
    res.status(500).json({ success: false, message: 'Server Error', error: error.message });
  }
});

// Get clients and operators
router.get('/clients', async (req, res) => {
  try {
    const [rows] = await pool.query(
      "SELECT id, full_name as name, email, phone_number, role, is_frozen, created_at FROM users WHERE role IN ('Client', 'Operator') ORDER BY created_at DESC"
    );
    res.json({ status: 'success', customers: rows });
  } catch (error) {
    console.error('Fetch Admin Clients Error:', error);
    res.status(500).json({ status: 'error', message: 'Server Error' });
  }
});

// Get a specific client/operator
router.get('/clients/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const [rows] = await pool.query(
      "SELECT id, full_name as name, email, phone_number, role, created_at FROM users WHERE id = ? AND role IN ('Client', 'Operator')",
      [id]
    );
    
    if (rows.length === 0) {
      return res.status(404).json({ status: 'error', message: 'Client not found' });
    }
    
    res.json({ status: 'success', customer: rows[0] });
  } catch (error) {
    console.error('Fetch Admin Client Details Error:', error);
    res.status(500).json({ status: 'error', message: 'Server Error' });
  }
});

// Toggle User Frozen Status
router.post('/clients/:id/freeze', async (req, res) => {
  try {
    const { id } = req.params;
    const { is_frozen } = req.body;
    
    // Get user email and name first
    const [users] = await pool.query("SELECT full_name, email FROM users WHERE id = ?", [id]);
    if (users.length === 0) {
      return res.status(404).json({ status: 'error', message: 'User not found' });
    }
    const user = users[0];

    await pool.query("UPDATE users SET is_frozen = ? WHERE id = ?", [is_frozen, id]);

    // Send email notification
    try {
      await sendFreezeNotification(user.email, {
        fullName: user.full_name,
        isFrozen: is_frozen === 1
      });
    } catch (emailErr) {
      console.error('Failed to send freeze notification email:', emailErr);
    }

    res.json({ status: 'success', message: `User ${is_frozen ? 'frozen' : 'unfrozen'} successfully` });
  } catch (error) {
    console.error('Freeze User Error:', error);
    res.status(500).json({ status: 'error', message: 'Server Error' });
  }
});


// Get all quotes
router.get('/quotes', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT qi.*, u.full_name as clientName, u.email as clientEmail, b.from_city, b.to_city
      FROM quotes_invoices qi
      JOIN users u ON qi.user_id = u.id
      LEFT JOIN bookings b ON qi.booking_id = b.id
      WHERE qi.type = 'Quote'
      ORDER BY qi.created_at DESC
    `);
    res.json(rows.map(r => ({
      id: r.id,
      status: r.status.toLowerCase(),
      clientName: r.clientName,
      clientEmail: r.clientEmail,
      amountUsd: r.amount,
      priceUsd: r.amount,
      aircraft: 'Requested Aircraft',
      validUntil: '7 days',
      createdAt: r.created_at,
      fromCity: r.from_city,
      toCity: r.to_city,
      notes: ''
    })));
  } catch (error) {
    console.error('Fetch Admin Quotes Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
});

// Get all invoices
router.get('/invoices', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT qi.*, u.full_name as clientName, u.email as clientEmail
      FROM quotes_invoices qi
      JOIN users u ON qi.user_id = u.id
      WHERE qi.type = 'Invoice'
      ORDER BY qi.created_at DESC
    `);
    res.json(rows.map(r => ({
      id: r.id,
      invoiceNumber: `INV-${new Date(r.created_at).getTime()}-${r.id}`,
      status: r.status.toLowerCase(),
      amountUsd: r.amount,
      issuedAt: r.created_at,
      depositAmountUsd: r.amount * 0.3, // Example default
      depositPaidUsd: r.status === 'Paid' ? r.amount : 0
    })));
  } catch (error) {
    console.error('Fetch Admin Invoices Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
});

// Update invoice status
router.patch('/invoices/:id/status', async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;
  try {
    await pool.query('UPDATE quotes_invoices SET status = ? WHERE id = ?', [status, id]);
    res.json({ message: 'Status updated' });
  } catch (error) {
    res.status(500).json({ message: 'Server Error' });
  }
});

// Send quote for a booking
router.post('/bookings/:bookingId/quote', async (req, res) => {
  const { bookingId } = req.params;
  const { priceUsd, aircraft, validUntil, notes } = req.body;
  
  try {
    // Get user details and booking route from booking
    const [bookings] = await pool.query(`
      SELECT b.user_id, u.email, u.full_name, b.from_city, b.to_city 
      FROM bookings b 
      JOIN users u ON b.user_id = u.id 
      WHERE b.id = ?
    `, [bookingId]);
    
    if (bookings.length === 0) return res.status(404).json({ message: 'Booking not found' });
    
    const { user_id, email, full_name, from_city, to_city } = bookings[0];

    const [result] = await pool.query(
      `INSERT INTO quotes_invoices (booking_id, user_id, type, amount, currency, status) 
       VALUES (?, ?, 'Quote', ?, 'USD', 'Sent')`,
      [bookingId, user_id, priceUsd]
    );

    const quoteId = result.insertId;

    // Send Quote Email with PDF
    await sendQuoteEmail(email, {
      id: quoteId,
      fullName: full_name,
      email: email,
      fromCity: from_city || 'Requested Route',
      toCity: to_city || 'Requested Route',
      date: new Date().toLocaleDateString(),
      price: priceUsd
    });

    // Create Notification
    await pool.query(
      `INSERT INTO notifications (user_id, title, message, type) 
       VALUES (?, ?, ?, 'BookingUpdate')`,
      [user_id, 'New Quote Received', `We have sent you a quote for your flight from ${from_city} to ${to_city}. Check your email or dashboard for details.`]
    );

    res.status(201).json({ message: 'Quote created successfully' });
  } catch (error) {
    console.error('Create Quote Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
});

// Send quote for a charter request
router.post('/charters/:charterId/quote', async (req, res) => {
  const { charterId } = req.params;
  const { priceUsd, aircraft, validUntil, notes } = req.body;
  
  try {
    // Get charter details
    const [charters] = await pool.query(`
      SELECT c.user_id, c.email, c.full_name, c.origin_location, c.destination_location 
      FROM charter_requests c 
      WHERE c.id = ?
    `, [charterId]);
    
    if (charters.length === 0) return res.status(404).json({ message: 'Charter request not found' });
    
    const { user_id, email, full_name, origin_location, destination_location } = charters[0];

    const [result] = await pool.query(
      `INSERT INTO quotes_invoices (charter_id, user_id, type, amount, currency, status) 
       VALUES (?, ?, 'Quote', ?, 'USD', 'Sent')`,
      [charterId, user_id, priceUsd]
    );

    const quoteId = result.insertId;

    // Send Quote Email with PDF
    if (email) {
      await sendQuoteEmail(email, {
        id: quoteId,
        fullName: full_name,
        email: email,
        fromCity: origin_location || 'Requested Route',
        toCity: destination_location || 'Requested Route',
        date: new Date().toLocaleDateString(),
        price: priceUsd
      });
    }

    // Create Notification
    if (user_id) {
      await pool.query(
        `INSERT INTO notifications (user_id, title, message, type) 
         VALUES (?, ?, ?, 'BookingUpdate')`,
        [user_id, 'Charter Quote Received', `We have sent you a quote for your charter from ${origin_location} to ${destination_location}.`]
      );
    }

    res.status(201).json({ message: 'Quote created successfully' });
  } catch (error) {
    console.error('Create Charter Quote Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
});

// ==========================
// FLIGHT CRUD OPERATIONS
// ==========================

// Get all flights with joined data
router.get('/flights', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT f.*, 
        COALESCE(f.departure_airport_name, dep.city_name, f.departure_airport_code) as dep_city, 
        COALESCE(f.departure_airport_name, dep.airport_name, 'Unknown') as dep_airport,
        COALESCE(f.arrival_airport_name, arr.city_name, f.arrival_airport_code) as arr_city, 
        COALESCE(f.arrival_airport_name, arr.airport_name, 'Unknown') as arr_airport,
        a.tail_number, at.model_name, at.capacity
      FROM flights f
      LEFT JOIN airports dep ON f.departure_airport_code = dep.iata_code
      LEFT JOIN airports arr ON f.arrival_airport_code = arr.iata_code
      LEFT JOIN aircraft a ON f.aircraft_id = a.id
      LEFT JOIN aircraft_types at ON a.aircraft_type_id = at.id
      ORDER BY f.id DESC
    `);
    res.json({ status: 'success', flights: rows });
  } catch (error) {
    console.error('Fetch Admin Flights Error:', error);
    res.status(500).json({ status: 'error', message: 'Server Error' });
  }
});

// Get form data for dropdowns (aircraft instances, airports)
router.get('/flight-form-data', async (req, res) => {
  try {
    const [airports] = await pool.query("SELECT iata_code, city_name, airport_name, scope FROM airports ORDER BY city_name ASC");
    const [aircraft] = await pool.query(`
      SELECT a.id, a.tail_number, at.model_name, at.capacity
      FROM aircraft a
      JOIN aircraft_types at ON a.aircraft_type_id = at.id
    `);
    res.json({ status: 'success', airports, aircraft });
  } catch (error) {
    console.error('Fetch Form Data Error:', error);
    res.status(500).json({ status: 'error', message: 'Server Error' });
  }
});

// Create new flight
router.post('/flights', async (req, res) => {
  try {
    let {
      aircraft_id, departure_airport_code, departure_airport_name, 
      arrival_airport_code, arrival_airport_name,
      departure_window_start, departure_window_end, base_price,
      discount_percentage, status
    } = req.body;

    // Auto-generate aircraft_id if not provided
    if (!aircraft_id) {
      const [aircraft] = await pool.query("SELECT id FROM aircraft LIMIT 1;");
      if (aircraft.length > 0) {
        aircraft_id = aircraft[0].id;
      } else {
        return res.status(400).json({ status: 'error', message: 'No aircraft available in database. Create an aircraft first.' });
      }
    }

    const [result] = await pool.query(
      `INSERT INTO flights 
       (aircraft_id, departure_airport_code, departure_airport_name, arrival_airport_code, arrival_airport_name, departure_window_start, departure_window_end, base_price, discount_percentage, status) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [aircraft_id, departure_airport_code, departure_airport_name, arrival_airport_code, arrival_airport_name, departure_window_start, departure_window_end, base_price, discount_percentage, status || 'Available']
    );

    res.json({ status: 'success', message: 'Flight created successfully', id: result.insertId });

    // ==========================================
    // START ROUTE MATCHING ALGORITHM
    // ==========================================
    const flightId = result.insertId;
    (async () => {
      try {
        // 1. Fetch all active saved routes that match the origin and destination
        // We use a date check and budget check if available
        const [matches] = await pool.query(`
          SELECT sr.*, u.full_name, u.email 
          FROM saved_routes sr
          JOIN users u ON sr.user_id = u.id
          WHERE sr.origin_airport_code = ? 
            AND sr.destination_airport_code = ?
            AND sr.is_active = 1
            AND (sr.max_budget IS NULL OR sr.max_budget >= ?)
            AND (sr.earliest_date IS NULL OR sr.earliest_date <= ?)
            AND (sr.latest_date IS NULL OR sr.latest_date >= ?)
        `, [
          departure_airport_code, 
          arrival_airport_code, 
          base_price * (1 - (discount_percentage || 0) / 100), // Check against discounted price
          departure_window_start,
          departure_window_start
        ]);

        console.log(`Matching algorithm found ${matches.length} matches for flight ${flightId}`);

        for (const match of matches) {
          // Send Email
          await sendRouteMatchEmail(match.email, {
            fullName: match.full_name,
            fromCity: departure_airport_name || departure_airport_code,
            toCity: arrival_airport_name || arrival_airport_code,
            date: new Date(departure_window_start).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
            price: base_price * (1 - (discount_percentage || 0) / 100),
            discount: discount_percentage,
            id: flightId
          });

          // Create Notification in Database
          await pool.query(`
            INSERT INTO notifications (user_id, title, message, type) 
            VALUES (?, ?, ?, 'RouteMatch')
          `, [
            match.user_id, 
            'New Route Match Found!', 
            `A new flight from ${departure_airport_code} to ${arrival_airport_code} is available for ₦${Number(base_price * (1 - (discount_percentage || 0) / 100)).toLocaleString()}.`
          ]);
        }
      } catch (matchErr) {
        console.error('Route Matching Algorithm Error:', matchErr);
      }
    })();
    // ==========================================
    // END ROUTE MATCHING ALGORITHM
    // ==========================================

  } catch (error) {
    console.error('Create Flight Error:', error);
    res.status(500).json({ status: 'error', message: error.message });
  }
});

// Update flight
router.put('/flights/:id', async (req, res) => {
  try {
    const { id } = req.params;
    let {
      aircraft_id, departure_airport_code, departure_airport_name,
      arrival_airport_code, arrival_airport_name,
      departure_window_start, departure_window_end, base_price,
      discount_percentage, status
    } = req.body;

    // If aircraft_id is not provided, keep the existing one
    if (!aircraft_id) {
      const [existing] = await pool.query("SELECT aircraft_id FROM flights WHERE id = ?", [id]);
      if (existing.length > 0) {
        aircraft_id = existing[0].aircraft_id;
      }
    }

    await pool.query(
      `UPDATE flights SET 
       aircraft_id = ?, departure_airport_code = ?, departure_airport_name = ?, 
       arrival_airport_code = ?, arrival_airport_name = ?, 
       departure_window_start = ?, departure_window_end = ?, 
       base_price = ?, discount_percentage = ?, status = ?
       WHERE id = ?`,
      [aircraft_id, departure_airport_code, departure_airport_name, arrival_airport_code, arrival_airport_name, departure_window_start, departure_window_end, base_price, discount_percentage, status, id]
    );

    res.json({ status: 'success', message: 'Flight updated successfully' });
  } catch (error) {
    console.error('Update Flight Error:', error);
    res.status(500).json({ status: 'error', message: error.message });
  }
});

// Delete flight
router.delete('/flights/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await pool.query("DELETE FROM flights WHERE id = ?", [id]);
    res.json({ status: 'success', message: 'Flight deleted successfully' });
  } catch (error) {
    console.error('Delete Flight Error:', error);
    res.status(500).json({ status: 'error', message: 'Cannot delete flight, it might be tied to existing bookings.' });
  }
});

// ==========================
// OPERATOR CRUD OPERATIONS
// ==========================

// Get all operators
router.get('/operators', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT op.*, u.full_name as owner_name, u.email as owner_email 
      FROM operator_profiles op
      LEFT JOIN users u ON op.user_id = u.id
      ORDER BY op.id DESC
    `);
    res.json({ status: 'success', operators: rows });
  } catch (error) {
    console.error('Fetch Admin Operators Error:', error);
    res.status(500).json({ status: 'error', message: 'Server Error' });
  }
});

// Create operator
router.post('/operators', async (req, res) => {
  try {
    const { user_id, company_name, contact_email, base_airport_code, license_number, contact_phone, is_verified } = req.body;
    const [result] = await pool.query(
      "INSERT INTO operator_profiles (user_id, company_name, contact_email, base_airport_code, license_number, contact_phone, is_verified) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [user_id, company_name, contact_email, base_airport_code, license_number, contact_phone, is_verified || 0]
    );
    res.json({ status: 'success', message: 'Operator profile created successfully', id: result.insertId });
  } catch (error) {
    console.error('Create Operator Error:', error);
    res.status(500).json({ status: 'error', message: 'Server Error' });
  }
});

// Update operator
router.put('/operators/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { company_name, contact_email, base_airport_code, license_number, contact_phone, is_verified } = req.body;
    await pool.query(
      "UPDATE operator_profiles SET company_name = ?, contact_email = ?, base_airport_code = ?, license_number = ?, contact_phone = ?, is_verified = ? WHERE id = ?",
      [company_name, contact_email, base_airport_code, license_number, contact_phone, is_verified, id]
    );
    res.json({ status: 'success', message: 'Operator profile updated successfully' });
  } catch (error) {
    console.error('Update Operator Error:', error);
    res.status(500).json({ status: 'error', message: 'Server Error' });
  }
});

// Delete operator
router.delete('/operators/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await pool.query("DELETE FROM operator_profiles WHERE id = ?", [id]);
    res.json({ status: 'success', message: 'Operator profile deleted successfully' });
  } catch (error) {
    console.error('Delete Operator Error:', error);
    res.status(500).json({ status: 'error', message: 'Server Error' });
  }
});

// ==========================
// BOOKING MANAGEMENT
// ==========================

// Get all bookings
router.get('/bookings', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT b.*, u.full_name as clientName, u.email as clientEmail,
             f.departure_airport_code, f.arrival_airport_code
      FROM bookings b
      LEFT JOIN users u ON b.user_id = u.id
      LEFT JOIN flights f ON b.flight_id = f.id
      ORDER BY b.booking_date DESC
    `);
    res.json({ status: 'success', bookings: rows });
  } catch (error) {
    console.error('Fetch Admin Bookings Error:', error);
    res.status(500).json({ status: 'error', message: 'Server Error' });
  }
});

// Update booking status
router.put('/bookings/:id/status', async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    await pool.query("UPDATE bookings SET status = ? WHERE id = ?", [status, id]);
    res.json({ status: 'success', message: 'Booking status updated' });
  } catch (error) {
    console.error('Update Booking Status Error:', error);
    res.status(500).json({ status: 'error', message: 'Server Error' });
  }
});

// ==========================
// CHARTER REQUESTS
// ==========================

// Get all charter requests
router.get('/charter-requests', async (req, res) => {
  try {
    const [rows] = await pool.query("SELECT * FROM charter_requests ORDER BY created_at DESC");
    res.json({ status: 'success', requests: rows });
  } catch (error) {
    console.error('Fetch Admin Charter Requests Error:', error);
    res.status(500).json({ status: 'error', message: 'Server Error' });
  }
});

// Update charter request status
router.put('/charter-requests/:id/status', async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    await pool.query("UPDATE charter_requests SET status = ? WHERE id = ?", [status, id]);
    res.json({ status: 'success', message: 'Charter request status updated' });
  } catch (error) {
    console.error('Update Charter Request Status Error:', error);
    res.status(500).json({ status: 'error', message: 'Server Error' });
  }
});

// ==========================
// ADMIN STAFF MANAGEMENT
// ==========================

// Middleware to ensure ONLY SuperAdmins can manage other admins
const superAdminOnly = (req, res, next) => {
  if (req.user && req.user.role === 'SuperAdmin') {
    next();
  } else {
    res.status(403).json({ status: 'error', message: 'Unauthorized: SuperAdmin access required' });
  }
};

// Get all admins
router.get('/admins', superAdminOnly, async (req, res) => {
  try {
    const [rows] = await pool.query("SELECT id, email, phone, role, created_at FROM admins ORDER BY created_at DESC");
    res.json({ status: 'success', admins: rows });
  } catch (error) {
    console.error('Fetch Admins Error:', error);
    res.status(500).json({ status: 'error', message: 'Server Error' });
  }
});

// Create new admin
router.post('/admins', superAdminOnly, async (req, res) => {
  try {
    const { email, phone, password, role } = req.body;
    const password_hash = await bcrypt.hash(password, 10);
    const id = nanoid();

    await pool.query(
      "INSERT INTO admins (id, email, phone, password_hash, role) VALUES (?, ?, ?, ?, ?)",
      [id, email, phone, password_hash, role || 'Admin']
    );
    res.json({ status: 'success', message: 'Admin created successfully' });
  } catch (error) {
    console.error('Create Admin Error:', error);
    res.status(500).json({ status: 'error', message: error.message });
  }
});

// Update admin
router.put('/admins/:id', superAdminOnly, async (req, res) => {
  try {
    const { id } = req.params;
    const { email, phone, password, role } = req.body;
    
    if (password) {
      const password_hash = await bcrypt.hash(password, 10);
      await pool.query(
        "UPDATE admins SET email = ?, phone = ?, password_hash = ?, role = ? WHERE id = ?",
        [email, phone, password_hash, role, id]
      );
    } else {
      await pool.query(
        "UPDATE admins SET email = ?, phone = ?, role = ? WHERE id = ?",
        [email, phone, role, id]
      );
    }
    res.json({ status: 'success', message: 'Admin updated successfully' });
  } catch (error) {
    console.error('Update Admin Error:', error);
    res.status(500).json({ status: 'error', message: error.message });
  }
});

// Delete admin
router.delete('/admins/:id', superAdminOnly, async (req, res) => {
  try {
    const { id } = req.params;
    // Prevent self-deletion
    if (id === req.user.id) {
      return res.status(400).json({ status: 'error', message: 'You cannot delete yourself' });
    }
    await pool.query("DELETE FROM admins WHERE id = ?", [id]);
    res.json({ status: 'success', message: 'Admin deleted successfully' });
  } catch (error) {
    console.error('Delete Admin Error:', error);
    res.status(500).json({ status: 'error', message: error.message });
  }
});

// ==========================
// EMAIL MANAGEMENT
// ==========================

// Get sent emails history
router.get('/email/sent', async (req, res) => {
  try {
    const [rows] = await pool.query("SELECT * FROM sent_emails ORDER BY sent_at DESC");
    res.json({ success: true, status: 'success', emails: rows });
  } catch (error) {
    console.error('Fetch Sent Emails Error:', error);
    res.status(500).json({ success: false, status: 'error', message: 'Server Error' });
  }
});

// Send custom email with attachments
router.post('/email/send', async (req, res) => {
  try {
    const { to, subject, body, attachments } = req.body;
    
    // Send via service
    await sendBulkCustomEmail({ to, subject, body, attachments });

    // Store in history
    await pool.query(
      "INSERT INTO sent_emails (recipients, subject, body, attachments_count) VALUES (?, ?, ?, ?)",
      [to, subject, body, (attachments || []).length]
    );

    res.json({ success: true, status: 'success', message: 'Email(s) sent successfully!' });
  } catch (error) {
    console.error('Send Custom Email Error:', error);
    res.status(500).json({ success: false, status: 'error', message: error.message || 'Failed to send email' });
  }
});

// Update own profile
router.put('/profile', async (req, res) => {
  try {
    const adminId = req.user.id;
    const { full_name, email, phone, photo_url, password, currentPassword } = req.body;
    
    // If changing password, verify current password first
    if (password) {
      if (!currentPassword) {
        return res.status(400).json({ success: false, message: 'Current password is required to set a new password' });
      }

      const [admins] = await pool.query('SELECT password_hash FROM admins WHERE id = ?', [adminId]);
      if (admins.length === 0) return res.status(404).json({ success: false, message: 'Admin not found' });
      
      const isMatch = await bcrypt.compare(currentPassword, admins[0].password_hash);
      if (!isMatch) {
        return res.status(400).json({ success: false, message: 'Incorrect current password' });
      }
    }

    let query = "UPDATE admins SET full_name = ?, email = ?, phone = ?, photo_url = ?";
    let params = [full_name, email, phone, photo_url];

    if (password) {
      const salt = await bcrypt.genSalt(10);
      const hashedPassword = await bcrypt.hash(password, salt);
      query += ", password_hash = ?";
      params.push(hashedPassword);
    }

    query += " WHERE id = ?";
    params.push(adminId);

    await pool.query(query, params);

    res.json({ success: true, message: 'Profile updated successfully!' });
  } catch (error) {
    console.error('Update Profile Error:', error);
    res.status(500).json({ success: false, message: 'Server Error' });
  }
});

// Get contact messages
router.get('/messages', async (req, res) => {
    try {
        const [messages] = await pool.query('SELECT * FROM contact_messages ORDER BY created_at DESC');
        res.json({ status: 'success', messages });
    } catch (error) {
        console.error('Error fetching messages:', error);
        res.status(500).json({ status: 'error', message: 'Internal Server Error' });
    }
});

export default router;
