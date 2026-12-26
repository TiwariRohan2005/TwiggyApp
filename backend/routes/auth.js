import express from 'express';
import bcrypt from 'bcryptjs';
import User from '../models/User.js';
import { requireAuth, signToken } from '../middleware/auth.js';
import {
  SUPPORTED_CITIES,
  SUPPORTED_DIETS,
  SUPPORTED_ALLERGENS,
} from '../config/constants.js';

const router = express.Router();

function sanitizeUser(user) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    city: user.city,
    address: user.address,
    latitude: user.latitude,
    longitude: user.longitude,
    diet: user.diet,
    allergens: user.allergens,
    budget: user.budget,
    isEvalUser: user.isEvalUser,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

// POST /api/auth/register
router.post('/register', async (req, res, next) => {
  try {
    const {
      name,
      email,
      password,
      city,
      address = '',
      latitude = null,
      longitude = null,
      diet = 'veg',
      allergens = [],
      budget = 500,
    } = req.body;

    if (!name || typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({ message: 'Name is required' });
    }

    if (!email || typeof email !== 'string' || !email.includes('@')) {
      return res.status(400).json({ message: 'A valid email is required' });
    }

    if (!password || typeof password !== 'string' || password.length < 6) {
      return res
        .status(400)
        .json({ message: 'Password must be at least 6 characters' });
    }

    if (!SUPPORTED_CITIES.includes(city)) {
      return res.status(400).json({
        message: `City must be one of: ${SUPPORTED_CITIES.join(', ')}`,
      });
    }

    if (!SUPPORTED_DIETS.includes(diet)) {
      return res.status(400).json({
        message: `Diet must be one of: ${SUPPORTED_DIETS.join(', ')}`,
      });
    }

    if (
      !Array.isArray(allergens) ||
      !allergens.every((item) => SUPPORTED_ALLERGENS.includes(item))
    ) {
      return res.status(400).json({
        message: `Allergens must only contain: ${SUPPORTED_ALLERGENS.join(', ')}`,
      });
    }

    if (typeof budget !== 'number' || Number.isNaN(budget) || budget < 0) {
      return res
        .status(400)
        .json({ message: 'Budget must be a non-negative number' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return res.status(409).json({ message: 'Email is already registered' });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      passwordHash,
      city,
      address: typeof address === 'string' ? address.trim() : '',
      latitude: typeof latitude === 'number' ? latitude : null,
      longitude: typeof longitude === 'number' ? longitude : null,
      diet,
      allergens: [...new Set(allergens)],
      budget,
      isEvalUser: false,
    });

    const token = signToken(user);

    return res.status(201).json({
      token,
      user: sanitizeUser(user),
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: 'Email is already registered' });
    }
    next(error);
  }
});

// POST /api/auth/login
router.post('/login', async (req, res, next) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res
        .status(400)
        .json({ message: 'Email and password are required' });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail }).select(
      '+passwordHash'
    );

    if (!user) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    const isMatch = await bcrypt.compare(String(password), user.passwordHash);
    if (!isMatch) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    const token = signToken(user);

    return res.status(200).json({
      token,
      user: sanitizeUser(user),
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/auth/me
router.get('/me', requireAuth, (req, res) => {
  res.status(200).json({ user: sanitizeUser(req.user) });
});

export default router;
