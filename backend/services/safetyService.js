import { SUPPORTED_ALLERGENS, SUPPORTED_DIETS } from '../config/constants.js';

// Approximate city centers (lat, lng) used only when user coordinates are unavailable
export const CITY_CENTERS = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 },
};

// Simple documented average city delivery travel speed assumption
export const AVG_TRAVEL_SPEED_KMH = 25;
export const BASE_HANDOFF_MINUTES = 5;

export function normalizeAllergens(allergens = []) {
  if (!Array.isArray(allergens)) return [];
  return [
    ...new Set(
      allergens
        .filter((a) => typeof a === 'string')
        .map((a) => a.trim().toLowerCase())
        .filter((a) => a.length > 0)
    ),
  ];
}

/**
 * Deterministic diet and allergen safety check for a single dish.
 * Fails closed if dish safety metadata is missing or invalid.
 */
export function evaluateDishSafety(dish, { diet, allergens = [] } = {}) {
  if (!dish || typeof dish !== 'object') {
    return { safe: false, reason: 'Dish data is missing' };
  }

  // Validate dish metadata exists and is well-typed
  const validVegTypes = ['veg', 'egg', 'nonveg'];
  if (!validVegTypes.includes(dish.veg_type)) {
    return { safe: false, reason: 'Dish has missing or invalid veg_type metadata' };
  }

  if (!Array.isArray(dish.allergens)) {
    return { safe: false, reason: 'Dish has missing or invalid allergen metadata' };
  }

  const normalizedDiet = typeof diet === 'string' ? diet.trim().toLowerCase() : null;
  if (normalizedDiet && !SUPPORTED_DIETS.includes(normalizedDiet)) {
    return { safe: false, reason: `Unsupported diet: ${diet}` };
  }

  // Diet rules
  if (normalizedDiet === 'veg' && dish.veg_type !== 'veg') {
    return {
      safe: false,
      reason: `Dish "${dish.name}" (${dish.veg_type}) violates vegetarian diet`,
    };
  }

  if (normalizedDiet === 'jain') {
    if (dish.veg_type !== 'veg' || dish.jain_friendly !== true) {
      return {
        safe: false,
        reason: `Dish "${dish.name}" is not Jain-friendly`,
      };
    }
  }

  if (normalizedDiet === 'eggetarian' && dish.veg_type === 'nonveg') {
    return {
      safe: false,
      reason: `Dish "${dish.name}" (nonveg) violates eggetarian diet`,
    };
  }

  // Allergen rules
  const userAllergens = normalizeAllergens(allergens).filter((a) =>
    SUPPORTED_ALLERGENS.includes(a)
  );
  const dishAllergens = normalizeAllergens(dish.allergens);
  const matched = dishAllergens.filter((a) => userAllergens.includes(a));

  if (matched.length > 0) {
    return {
      safe: false,
      reason: `Dish "${dish.name}" contains restricted allergen(s): ${matched.join(', ')}`,
    };
  }

  return { safe: true, reason: null };
}

/**
 * Haversine distance in kilometers between two lat/lng points.
 */
export function haversineDistanceKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Estimates delivery time: max(prep_minutes) + travel time at AVG_TRAVEL_SPEED_KMH + handoff.
 * Falls back to city-center approximation if user coordinates are unavailable.
 */
export function estimateDeliveryEta(restaurant, prepMinutes = 15, user = null) {
  let targetLat = user?.latitude;
  let targetLng = user?.longitude;
  let isEstimated = false;

  if (typeof targetLat !== 'number' || typeof targetLng !== 'number') {
    const cityKey = user?.city || restaurant?.city;
    const center = CITY_CENTERS[cityKey] || CITY_CENTERS.Bengaluru;
    targetLat = center.lat;
    targetLng = center.lng;
    isEstimated = true;
  }

  const distanceKm = haversineDistanceKm(
    restaurant.lat,
    restaurant.lng,
    targetLat,
    targetLng
  );
  const travelMinutes = Math.ceil((distanceKm / AVG_TRAVEL_SPEED_KMH) * 60);
  const etaMinutes = Math.max(10, Math.ceil(prepMinutes) + travelMinutes + BASE_HANDOFF_MINUTES);

  return {
    etaMinutes,
    distanceKm: Number(distanceKm.toFixed(2)),
    prepMinutes: Math.ceil(prepMinutes),
    travelMinutes,
    isEstimated,
  };
}

/**
 * Parses current time in Indian Standard Time (Asia/Kolkata, UTC+5:30)
 * as minutes since midnight (0..1439).
 */
export function getIstMinutesSinceMidnight(now = new Date()) {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(now);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 0) % 24;
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  return hour * 60 + minute;
}

/**
 * Checks whether an "HH:MM-HH:MM" schedule is open at `now` (in IST).
 * Supports overnight ranges crossing midnight (e.g. "18:00-02:00").
 */
export function isWithinOpenHours(openHours, now = new Date()) {
  if (typeof openHours !== 'string') return false;
  const match = openHours.trim().match(/^(\d{2}):(\d{2})-(\d{2}):(\d{2})$/);
  if (!match) return false;

  const startMin = Number(match[1]) * 60 + Number(match[2]);
  const endMin = Number(match[3]) * 60 + Number(match[4]);
  const currentMin = getIstMinutesSinceMidnight(now);

  if (startMin === endMin) {
    return true; // 24 hours
  }

  if (endMin > startMin) {
    // Same-day range, e.g. 10:00-23:00
    return currentMin >= startMin && currentMin < endMin;
  }

  // Overnight range crossing midnight, e.g. 18:00-02:00
  return currentMin >= startMin || currentMin < endMin;
}

/**
 * Combined restaurant availability:
 * Both dataset `is_open === true` AND current IST time within `open_hours` must hold.
 */
export function checkRestaurantAvailability(restaurant, now = new Date()) {
  if (!restaurant) {
    return { available: false, reason: 'Restaurant not found' };
  }
  if (restaurant.is_open !== true) {
    return { available: false, reason: 'Restaurant is marked closed' };
  }
  if (!isWithinOpenHours(restaurant.open_hours, now)) {
    return {
      available: false,
      reason: `Restaurant is outside operating hours (${restaurant.open_hours} IST)`,
    };
  }
  return { available: true, reason: null };
}

/**
 * Checks whether a restaurant is in the user's configured delivery city.
 * Cross-city browsing is allowed, but cross-city ordering is rejected.
 */
export function checkDeliveryCity(restaurant, user = null) {
  if (!restaurant || !user?.city) {
    return { allowed: true, reason: null };
  }
  const restCity = String(restaurant.city || '').trim().toLowerCase();
  const userCity = String(user.city || '').trim().toLowerCase();
  if (restCity && userCity && restCity !== userCity) {
    return {
      allowed: false,
      reason: `Outside your delivery city (${user.city}). Please update your delivery city before ordering from ${restaurant.city}.`,
    };
  }
  return { allowed: true, reason: null };
}

/**
 * Strips untrusted free-text description for safe structured AI/tool responses.
 */
export function formatRestaurant(restaurant, { includeDescription = true, now = new Date(), user = null } = {}) {
  const availability = checkRestaurantAvailability(restaurant, now);
  const cityCheck = checkDeliveryCity(restaurant, user);
  const isDeliverable = cityCheck.allowed;
  const eta = isDeliverable ? estimateDeliveryEta(restaurant, 18, user) : null;

  const out = {
    id: restaurant.id,
    name: restaurant.name,
    city: restaurant.city,
    cuisine: restaurant.cuisine,
    lat: restaurant.lat,
    lng: restaurant.lng,
    rating: restaurant.rating,
    open_hours: restaurant.open_hours,
    is_open: restaurant.is_open,
    is_deliverable: isDeliverable,
    is_currently_available: availability.available && isDeliverable,
    availability_reason: !isDeliverable ? cityCheck.reason : availability.reason,
    price_band: restaurant.price_band,
    estimated_eta_minutes: eta ? eta.etaMinutes : null,
    eta_is_estimated: eta ? eta.isEstimated : null,
  };

  if (includeDescription) {
    out.description = restaurant.description;
  }

  return out;
}

export function createHttpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}
