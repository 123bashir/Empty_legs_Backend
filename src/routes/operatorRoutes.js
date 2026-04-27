import express from 'express';
import pool from '../db/index.js';

const router = express.Router();

router.get('/', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT 
        op.id,
        op.company_name as name,
        LOWER(REPLACE(op.company_name, ' ', '-')) as slug,
        op.license_number as license,
        op.contact_phone as phone,
        op.is_verified as verified,
        a.city_name as baseCity,
        a.iata_code as baseCode,
        a.country as country
      FROM operator_profiles op
      JOIN users u ON op.user_id = u.id
      LEFT JOIN airports a ON op.base_airport_code = a.iata_code
      WHERE u.is_frozen = 0
    `);

    const formatted = rows.map(r => ({
      ...r,
      logoUrl: null,
      fleetSize: Math.floor(Math.random() * 10) + 2, // Dummy data for UI
      rating: { avg: 4.5, count: 12 }, // Dummy data for UI
      description: `Trusted operator based in ${r.baseCity}. Licensed as ${r.license}.`,
      certifications: ['NCAA Certified', 'Safety First'],
      reviews: []
    }));

    res.json(formatted);
  } catch (error) {
    console.error('Fetch Operators Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
});

router.get('/:slug', async (req, res) => {
  const { slug } = req.params;
  try {
    const [rows] = await pool.query(`
      SELECT 
        op.id,
        op.company_name as name,
        LOWER(REPLACE(op.company_name, ' ', '-')) as slug,
        op.license_number as license,
        op.contact_phone as phone,
        op.is_verified as verified,
        a.city_name as baseCity,
        a.iata_code as baseCode,
        a.country as country
      FROM operator_profiles op
      JOIN users u ON op.user_id = u.id
      LEFT JOIN airports a ON op.base_airport_code = a.iata_code
      WHERE u.is_frozen = 0
      HAVING slug = ?
    `, [slug]);

    if (rows.length === 0) return res.status(404).json({ message: 'Not found' });

    const r = rows[0];
    const formatted = {
      ...r,
      logoUrl: null,
      fleetSize: 8,
      rating: { avg: 4.8, count: 24 },
      description: `Trusted operator based in ${r.baseCity}. Licensed as ${r.license}. They provide high-quality charter services with a focus on safety and reliability.`,
      certifications: ['NCAA Certified', 'Safety First', 'Premium Service'],
      reviews: [
        { id: 1, title: 'Excellent service', body: 'Very professional team and clean aircraft.', rating: 5, createdAt: new Date() }
      ]
    };

    res.json(formatted);
  } catch (error) {
    console.error('Fetch Operator Detail Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
});

export default router;
