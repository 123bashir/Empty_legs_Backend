import express from 'express';
import pool from '../db/index.js';

const router = express.Router();

router.post('/', async (req, res) => {
  const { full_name, email, phone, company, message } = req.body;

  try {
    await pool.query(
      'INSERT INTO contact_messages (full_name, email, phone, company, message) VALUES (?, ?, ?, ?, ?)',
      [full_name, email, phone, company || null, message]
    );

    res.status(201).json({
      message: 'Thank you! Your message has been sent successfully.',
      success: true
    });
  } catch (error) {
    console.error('Contact Form Error:', error);
    res.status(500).json({ message: 'Internal Server Error. Please try again later.' });
  }
});

export default router;
