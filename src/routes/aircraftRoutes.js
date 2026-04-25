import express from 'express';
import pool from '../db/index.js';

const router = express.Router();

// Get aircraft for the fleet section
router.get('/', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT 
        id,
        model_name as name,
        category as tier,
        capacity as seats,
        CONCAT('Up to ', range_nm, ' nm') as rangeLabel,
        'Nigeria & Worldwide' as useLabel,
        image_url as photoUrl
      FROM aircraft_types
    `);
    res.json(rows);
  } catch (error) {
    console.error('Fetch Aircraft Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
});

export default router;
