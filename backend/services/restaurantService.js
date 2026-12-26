import Restaurant from '../models/Restaurant.js';
import Dish from '../models/Dish.js';
import {
  SUPPORTED_ALLERGENS,
  SUPPORTED_DIETS,
} from '../config/constants.js';
import {
  checkDeliveryCity,
  createHttpError,
  estimateDeliveryEta,
  evaluateDishSafety,
  formatRestaurant,
  normalizeAllergens,
} from './safetyService.js';

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function resolvePreferences(query = {}, user = null) {
  const diet = query.diet ?? user?.diet ?? null;
  if (diet !== null && diet !== '' && !SUPPORTED_DIETS.includes(diet)) {
    throw createHttpError(
      400,
      `Diet must be one of: ${SUPPORTED_DIETS.join(', ')}`
    );
  }

  let allergens;
  if (query.allergens !== undefined) {
    const raw = Array.isArray(query.allergens)
      ? query.allergens
      : String(query.allergens)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
    allergens = normalizeAllergens(raw);
  } else if (Array.isArray(user?.allergens)) {
    allergens = normalizeAllergens(user.allergens);
  } else {
    allergens = [];
  }

  const invalidAllergens = allergens.filter((a) => !SUPPORTED_ALLERGENS.includes(a));
  if (invalidAllergens.length > 0) {
    throw createHttpError(
      400,
      `Invalid allergens: ${invalidAllergens.join(', ')}`
    );
  }

  return {
    diet: diet || null,
    allergens,
  };
}

export async function searchRestaurants(query = {}, user = null, options = {}) {
  const {
    city,
    name,
    q,
    cuisine,
    minRating,
    maxPriceBand,
    dish,
    maxPrice,
    minPrice,
    maxSpice,
    openOnly,
    maxEta,
    page = 1,
    limit = 20,
    includeDescription = true,
  } = query;

  const now = options.now || new Date();
  const safePage = Math.max(1, Number.parseInt(page, 10) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 20));
  const prefs = resolvePreferences(query, user);

  const filter = {};
  const resolvedCity = city || (user?.city && !name && !q ? user.city : null);
  if (resolvedCity) {
    filter.city = new RegExp(`^${escapeRegex(resolvedCity)}$`, 'i');
  }
  if (name || q) {
    filter.name = new RegExp(escapeRegex(name || q), 'i');
  }
  if (cuisine) {
    filter.cuisine = new RegExp(escapeRegex(cuisine), 'i');
  }
  if (minRating !== undefined && minRating !== '') {
    const r = Number(minRating);
    if (!Number.isNaN(r)) filter.rating = { $gte: r };
  }
  if (maxPriceBand !== undefined && maxPriceBand !== '') {
    const pb = Number(maxPriceBand);
    if (!Number.isNaN(pb)) filter.price_band = { $lte: pb };
  }
  if (String(openOnly) === 'true') {
    filter.is_open = true;
  }

  const restaurants = await Restaurant.find(filter).sort({ rating: -1, id: 1 }).lean();

  // Optional dish-level filter (dish name, price, spice, diet, allergens)
  const needsDishFilter =
    Boolean(dish) ||
    (maxPrice !== undefined && maxPrice !== '') ||
    (minPrice !== undefined && minPrice !== '') ||
    (maxSpice !== undefined && maxSpice !== '');

  let matchedRestaurantIds = null;
  if (needsDishFilter && restaurants.length > 0) {
    const dishFilter = {
      restaurant_id: { $in: restaurants.map((r) => r.id) },
    };
    if (dish) dishFilter.name = new RegExp(escapeRegex(dish), 'i');
    if (maxPrice !== undefined && maxPrice !== '') {
      const mp = Number(maxPrice);
      if (!Number.isNaN(mp)) dishFilter.price = { ...(dishFilter.price || {}), $lte: mp };
    }
    if (minPrice !== undefined && minPrice !== '') {
      const mn = Number(minPrice);
      if (!Number.isNaN(mn)) dishFilter.price = { ...(dishFilter.price || {}), $gte: mn };
    }
    if (maxSpice !== undefined && maxSpice !== '') {
      const ms = Number(maxSpice);
      if (!Number.isNaN(ms)) dishFilter.spice_level = { $lte: ms };
    }

    const candidateDishes = await Dish.find(dishFilter).lean();
    matchedRestaurantIds = new Set();
    for (const d of candidateDishes) {
      if (evaluateDishSafety(d, prefs).safe) {
        matchedRestaurantIds.add(d.restaurant_id);
      }
    }
  }

  let formatted = restaurants
    .filter((r) => !matchedRestaurantIds || matchedRestaurantIds.has(r.id))
    .map((r) => formatRestaurant(r, { includeDescription, now, user }));

  if (String(openOnly) === 'true') {
    formatted = formatted.filter((r) => r.is_currently_available);
  }

  if (maxEta !== undefined && maxEta !== '') {
    const me = Number(maxEta);
    if (!Number.isNaN(me)) {
      formatted = formatted.filter(
        (r) => r.estimated_eta_minutes !== null && r.estimated_eta_minutes <= me
      );
    }
  }

  const total = formatted.length;
  const totalPages = Math.max(1, Math.ceil(total / safeLimit));
  const start = (safePage - 1) * safeLimit;
  const items = formatted.slice(start, start + safeLimit);

  return {
    restaurants: items,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages,
    },
    appliedFilters: {
      city: resolvedCity || null,
      diet: prefs.diet,
      allergens: prefs.allergens,
    },
  };
}

export async function getRestaurantById(restaurantId, user = null, options = {}) {
  const restaurant = await Restaurant.findOne({ id: restaurantId }).lean();
  if (!restaurant) {
    throw createHttpError(404, `Restaurant "${restaurantId}" not found`);
  }
  const includeDescription =
    options.includeDescription !== undefined ? options.includeDescription : true;
  return formatRestaurant(restaurant, {
    includeDescription,
    now: options.now || new Date(),
    user,
  });
}

export async function getRestaurantMenu(restaurantId, query = {}, user = null, options = {}) {
  const restaurant = await Restaurant.findOne({ id: restaurantId }).lean();
  if (!restaurant) {
    throw createHttpError(404, `Restaurant "${restaurantId}" not found`);
  }

  const prefs = resolvePreferences(query, user);
  const {
    q,
    minPrice,
    maxPrice,
    maxSpice,
    minRating,
    page = 1,
    limit = 50,
    includeDescription = true,
  } = query;

  const safePage = Math.max(1, Number.parseInt(page, 10) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 50));

  const dishFilter = { restaurant_id: restaurantId };
  if (q) dishFilter.name = new RegExp(escapeRegex(q), 'i');
  if (minPrice !== undefined && minPrice !== '') {
    const mn = Number(minPrice);
    if (!Number.isNaN(mn)) dishFilter.price = { ...(dishFilter.price || {}), $gte: mn };
  }
  if (maxPrice !== undefined && maxPrice !== '') {
    const mp = Number(maxPrice);
    if (!Number.isNaN(mp)) dishFilter.price = { ...(dishFilter.price || {}), $lte: mp };
  }
  if (maxSpice !== undefined && maxSpice !== '') {
    const ms = Number(maxSpice);
    if (!Number.isNaN(ms)) dishFilter.spice_level = { $lte: ms };
  }
  if (minRating !== undefined && minRating !== '') {
    const mr = Number(minRating);
    if (!Number.isNaN(mr)) dishFilter.rating = { $gte: mr };
  }

  const allDishes = await Dish.find(dishFilter).sort({ id: 1 }).lean();

  // Deterministic safety filter: never return unsafe dishes as suitable recommendations
  const safeDishes = [];
  let filteredOutCount = 0;

  const cityCheck = checkDeliveryCity(restaurant, user);
  for (const dish of allDishes) {
    const check = evaluateDishSafety(dish, prefs);
    if (check.safe) {
      const eta = cityCheck.allowed
        ? estimateDeliveryEta(restaurant, dish.prep_minutes, user)
        : null;
      safeDishes.push({
        id: dish.id,
        restaurant_id: dish.restaurant_id,
        name: dish.name,
        veg_type: dish.veg_type,
        jain_friendly: dish.jain_friendly,
        spice_level: dish.spice_level,
        allergens: dish.allergens,
        price: dish.price,
        prep_minutes: dish.prep_minutes,
        rating: dish.rating,
        estimated_eta_minutes: eta ? eta.etaMinutes : null,
      });
    } else {
      filteredOutCount += 1;
    }
  }

  const total = safeDishes.length;
  const totalPages = Math.max(1, Math.ceil(total / safeLimit));
  const start = (safePage - 1) * safeLimit;
  const items = safeDishes.slice(start, start + safeLimit);

  return {
    restaurant: formatRestaurant(restaurant, {
      includeDescription,
      now: options.now || new Date(),
      user,
    }),
    dishes: items,
    filteredOutCount,
    appliedFilters: prefs,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages,
    },
  };
}
