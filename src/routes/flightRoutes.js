import express from 'express';
import { searchFlights, getAirports, getFlight, createBooking } from '../controllers/flightController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = express.Router();

router.get('/', searchFlights);
router.get('/airports', getAirports);
router.get('/:id', getFlight);
router.post('/booking', protect, createBooking);

export default router;
