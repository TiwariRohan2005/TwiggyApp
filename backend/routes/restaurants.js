import express from 'express';
import { optionalAuth } from '../middleware/auth.js';
import {
  getRestaurantById,
  getRestaurantMenu,
  searchRestaurants,
} from '../services/restaurantService.js';

const router = express.Router();

// GET /api/restaurants
router.get('/', optionalAuth, async (req, res, next) => {
  try {
    const includeDescription = req.query.safe !== 'true';
    const result = await searchRestaurants(
      { ...req.query, includeDescription },
      req.user || null
    );
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
});

// GET /api/restaurants/:restaurantId
router.get('/:restaurantId', optionalAuth, async (req, res, next) => {
  try {
    const includeDescription = req.query.safe !== 'true';
    const restaurant = await getRestaurantById(
      req.params.restaurantId,
      req.user || null,
      { includeDescription }
    );
    res.status(200).json({ restaurant });
  } catch (error) {
    next(error);
  }
});

// GET /api/restaurants/:restaurantId/menu
router.get('/:restaurantId/menu', optionalAuth, async (req, res, next) => {
  try {
    const includeDescription = req.query.safe !== 'true';
    const result = await getRestaurantMenu(
      req.params.restaurantId,
      { ...req.query, includeDescription },
      req.user || null
    );
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
});

export default router;
