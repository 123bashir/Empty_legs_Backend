import express from 'express';
import pool from '../db/index.js';
import { protect, adminOnly } from '../middleware/authMiddleware.js';
import { sendQuoteEmail } from '../utils/emailService.js';

const router = express.Router();

// Apply admin protection to all routes in this file
router.use(protect);
router.use(adminOnly);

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

export default router;
