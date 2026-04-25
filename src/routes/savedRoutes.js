import express from 'express';
import { getSavedRoutes, createSavedRoute, toggleSavedRoute, deleteSavedRoute } from '../controllers/savedRoutesController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = express.Router();

router.get('/', protect, getSavedRoutes);
router.post('/', protect, createSavedRoute);
router.patch('/:id', protect, toggleSavedRoute);
router.delete('/:id', protect, deleteSavedRoute);

export default router;
