import express from 'express';
import pool from '../db/index.js';
import { protect } from '../middleware/authMiddleware.js';

const router = express.Router();

// Get my notifications
router.get('/me', protect, async (req, res) => {
  try {
    const [rows] = await pool.query(
      'SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC',
      [req.user.id]
    );
    res.json(rows);
  } catch (error) {
    res.status(500).json({ message: 'Server Error' });
  }
});

// Mark notification as read
router.patch('/:id/read', protect, async (req, res) => {
  try {
    await pool.query(
      'UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?',
      [req.params.id, req.user.id]
    );
    res.json({ message: 'Marked as read' });
  } catch (error) {
    res.status(500).json({ message: 'Server Error' });
  }
});

// Mark all as read
router.post('/read-all', protect, async (req, res) => {
  try {
    await pool.query(
      'UPDATE notifications SET is_read = 1 WHERE user_id = ?',
      [req.user.id]
    );
    res.json({ message: 'All marked as read' });
  } catch (error) {
    res.status(500).json({ message: 'Server Error' });
  }
});

export default router;
