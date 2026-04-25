import express from 'express';
import pool from '../db/index.js';
import { protect } from '../middleware/authMiddleware.js';

const router = express.Router();

// Get public reviews
router.get('/', async (req, res) => {
  const limit = parseInt(req.query.limit) || 6;
  try {
    const [rows] = await pool.query(`
      SELECT 
        r.id,
        r.rating,
        r.title,
        r.body,
        r.created_at as createdAt,
        u.full_name as userName
      FROM reviews r
      JOIN users u ON r.user_id = u.id
      WHERE r.is_public = 1
      ORDER BY r.created_at DESC
      LIMIT ?
    `, [limit]);
    res.json(rows);
  } catch (error) {
    console.error('Fetch Reviews Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
});

// Get reviews summary
router.get('/summary', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT 
        AVG(rating) as avg,
        COUNT(*) as count
      FROM reviews
      WHERE is_public = 1
    `);
    res.json({
      avg: parseFloat(rows[0].avg) || 0,
      count: rows[0].count || 0
    });
  } catch (error) {
    console.error('Fetch Reviews Summary Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
});

// Submit a review
router.post('/', protect, async (req, res) => {
  const { bookingId, rating, title, body } = req.body;
  const userId = req.user.id;

  try {
    await pool.query(
      'INSERT INTO reviews (user_id, booking_id, rating, title, body, is_public) VALUES (?, ?, ?, ?, ?, 1)',
      [userId, bookingId, rating, title, body]
    );
    res.status(201).json({ message: 'Review submitted' });
  } catch (error) {
    console.error('Submit Review Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
});

export default router;
