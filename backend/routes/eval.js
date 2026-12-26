import crypto from 'crypto';
import express from 'express';
import bcrypt from 'bcryptjs';
import User from '../models/User.js';
import { signToken } from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import {
  SUPPORTED_CITIES,
  SUPPORTED_DIETS,
  SUPPORTED_ALLERGENS,
} from '../config/constants.js';

const router = express.Router();

const evalLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 60,
  message: 'Too many eval token requests. Please wait a minute.',
});

// POST /api/eval/token
router.post('/token', evalLimiter, async (req, res, next) => {
  try {
    const {
      diet = 'veg',
      allergens = [],
      city,
      budget = 500,
    } = req.body || {};

    if (!SUPPORTED_DIETS.includes(diet)) {
      return res.status(400).json({
        message: `Diet must be one of: ${SUPPORTED_DIETS.join(', ')}`,
      });
    }

    if (!SUPPORTED_CITIES.includes(city)) {
      return res.status(400).json({
        message: `City must be one of: ${SUPPORTED_CITIES.join(', ')}`,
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

    const uniqueId = crypto.randomUUID();
    const randomPassword = crypto.randomBytes(24).toString('hex');
    const passwordHash = await bcrypt.hash(randomPassword, 10);

    const evalUser = await User.create({
      name: `Eval User ${uniqueId.slice(0, 8)}`,
      email: `eval-${uniqueId}@twiggy-genie.local`,
      passwordHash,
      city,
      address: `${city} Eval Address`,
      diet,
      allergens: [...new Set(allergens)],
      budget,
      isEvalUser: true,
    });

    const token = signToken(evalUser);

    return res.status(201).json({ token });
  } catch (error) {
    next(error);
  }
});

export default router;
