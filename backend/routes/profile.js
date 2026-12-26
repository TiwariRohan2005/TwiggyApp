import express from 'express';
import { requireAuth } from '../middleware/auth.js';
import {
  SUPPORTED_CITIES,
  SUPPORTED_DIETS,
  SUPPORTED_ALLERGENS,
} from '../config/constants.js';

const router = express.Router();

function formatProfile(user) {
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

// GET /api/profile
router.get('/', requireAuth, (req, res) => {
  res.status(200).json({ profile: formatProfile(req.user) });
});

// PUT /api/profile
router.put('/', requireAuth, async (req, res, next) => {
  try {
    const { address, city, diet, allergens, budget } = req.body;
    const user = req.user;

    if (address !== undefined) {
      if (typeof address !== 'string') {
        return res.status(400).json({ message: 'Address must be a string' });
      }
      user.address = address.trim();
    }

    if (city !== undefined) {
      if (!SUPPORTED_CITIES.includes(city)) {
        return res.status(400).json({
          message: `City must be one of: ${SUPPORTED_CITIES.join(', ')}`,
        });
      }
      user.city = city;
    }

    if (diet !== undefined) {
      if (!SUPPORTED_DIETS.includes(diet)) {
        return res.status(400).json({
          message: `Diet must be one of: ${SUPPORTED_DIETS.join(', ')}`,
        });
      }
      user.diet = diet;
    }

    if (allergens !== undefined) {
      if (
        !Array.isArray(allergens) ||
        !allergens.every((item) => SUPPORTED_ALLERGENS.includes(item))
      ) {
        return res.status(400).json({
          message: `Allergens must only contain: ${SUPPORTED_ALLERGENS.join(', ')}`,
        });
      }
      user.allergens = [...new Set(allergens)];
    }

    if (budget !== undefined) {
      if (typeof budget !== 'number' || Number.isNaN(budget) || budget < 0) {
        return res
          .status(400)
          .json({ message: 'Budget must be a non-negative number' });
      }
      user.budget = budget;
    }

    await user.save();

    return res.status(200).json({ profile: formatProfile(user) });
  } catch (error) {
    next(error);
  }
});

export default router;
