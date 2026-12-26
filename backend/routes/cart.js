import express from 'express';
import { requireAuth } from '../middleware/auth.js';
import {
  addCartItem,
  clearCart,
  getCart,
  removeCartItem,
  updateCartItem,
} from '../services/cartService.js';

const router = express.Router();

router.use(requireAuth);

// GET /api/cart
router.get('/', async (req, res, next) => {
  try {
    const cart = await getCart(req.user);
    res.status(200).json({ cart });
  } catch (error) {
    next(error);
  }
});

// POST /api/cart/items
router.post('/items', async (req, res, next) => {
  try {
    const { dishId, quantity = 1 } = req.body || {};
    const cart = await addCartItem(req.user, { dishId, quantity });
    res.status(200).json({ cart });
  } catch (error) {
    next(error);
  }
});

// PATCH /api/cart/items/:dishId
router.patch('/items/:dishId', async (req, res, next) => {
  try {
    const { quantity } = req.body || {};
    const cart = await updateCartItem(req.user, req.params.dishId, quantity);
    res.status(200).json({ cart });
  } catch (error) {
    next(error);
  }
});

// DELETE /api/cart/items/:dishId
router.delete('/items/:dishId', async (req, res, next) => {
  try {
    const cart = await removeCartItem(req.user, req.params.dishId);
    res.status(200).json({ cart });
  } catch (error) {
    next(error);
  }
});

// DELETE /api/cart
router.delete('/', async (req, res, next) => {
  try {
    const cart = await clearCart(req.user);
    res.status(200).json({ cart });
  } catch (error) {
    next(error);
  }
});

export default router;
