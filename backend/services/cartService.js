import Cart from '../models/Cart.js';
import Confirmation from '../models/Confirmation.js';
import Dish from '../models/Dish.js';
import Restaurant from '../models/Restaurant.js';
import {
  checkDeliveryCity,
  checkRestaurantAvailability,
  createHttpError,
  estimateDeliveryEta,
  evaluateDishSafety,
} from './safetyService.js';

export const MAX_ITEM_QUANTITY = 20;

export function validateQuantity(quantity) {
  if (
    typeof quantity !== 'number' ||
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity > MAX_ITEM_QUANTITY
  ) {
    throw createHttpError(
      400,
      `Quantity must be an integer between 1 and ${MAX_ITEM_QUANTITY}`
    );
  }
}

export async function invalidateUserConfirmations(userId) {
  await Confirmation.updateMany(
    { userId, used: false },
    { $set: { used: true } }
  );
}

export async function buildCartView(cart, user, now = new Date()) {
  if (!cart || !cart.items || cart.items.length === 0) {
    return {
      restaurantId: null,
      restaurantName: null,
      items: [],
      total: 0,
      version: cart?.version ?? 1,
      etaMinutes: null,
      etaIsEstimated: null,
      budget: user?.budget ?? null,
    };
  }

  const restaurant = await Restaurant.findOne({ id: cart.restaurantId }).lean();
  const dishIds = cart.items.map((item) => item.dishId);
  const dishes = await Dish.find({ id: { $in: dishIds } }).lean();
  const dishMap = new Map(dishes.map((d) => [d.id, d]));

  let total = 0;
  let maxPrep = 0;
  const items = cart.items.map((item) => {
    const dish = dishMap.get(item.dishId);
    const price = dish ? dish.price : 0;
    const subtotal = price * item.quantity;
    total += subtotal;
    if (dish && dish.prep_minutes > maxPrep) {
      maxPrep = dish.prep_minutes;
    }

    return {
      dishId: item.dishId,
      name: dish ? dish.name : 'Unknown dish',
      price,
      quantity: item.quantity,
      subtotal,
      veg_type: dish?.veg_type ?? null,
      jain_friendly: dish?.jain_friendly ?? false,
      allergens: dish?.allergens ?? [],
    };
  });

  const eta = restaurant ? estimateDeliveryEta(restaurant, maxPrep || 15, user) : null;

  return {
    restaurantId: cart.restaurantId,
    restaurantName: restaurant?.name ?? null,
    items,
    total,
    version: cart.version,
    etaMinutes: eta?.etaMinutes ?? null,
    etaIsEstimated: eta?.isEstimated ?? null,
    budget: user?.budget ?? null,
    updatedAt: cart.updatedAt,
    isAvailable: restaurant ? checkRestaurantAvailability(restaurant, now).available : false,
  };
}

export async function getCart(user, options = {}) {
  const cart = await Cart.findOne({ userId: user._id });
  return buildCartView(cart, user, options.now || new Date());
}

export async function addCartItem(user, { dishId, quantity = 1 }, options = {}) {
  validateQuantity(quantity);
  const now = options.now || new Date();

  if (!dishId || typeof dishId !== 'string') {
    throw createHttpError(400, 'dishId is required');
  }

  const dish = await Dish.findOne({ id: dishId }).lean();
  if (!dish) {
    throw createHttpError(404, `Dish "${dishId}" not found`);
  }

  const restaurant = await Restaurant.findOne({ id: dish.restaurant_id }).lean();
  const cityCheck = checkDeliveryCity(restaurant, user);
  if (!cityCheck.allowed) {
    throw createHttpError(400, cityCheck.reason);
  }
  const availability = checkRestaurantAvailability(restaurant, now);
  if (!availability.available) {
    throw createHttpError(400, availability.reason);
  }

  // Revalidate diet & allergen safety deterministically
  const safety = evaluateDishSafety(dish, {
    diet: user.diet,
    allergens: user.allergens,
  });
  if (!safety.safe) {
    throw createHttpError(400, safety.reason);
  }

  let cart = await Cart.findOne({ userId: user._id });
  if (!cart) {
    cart = new Cart({
      userId: user._id,
      restaurantId: restaurant.id,
      items: [],
      version: 1,
    });
  }

  // One restaurant per cart: reject without clearing existing items
  if (
    cart.items.length > 0 &&
    cart.restaurantId &&
    cart.restaurantId !== restaurant.id
  ) {
    throw createHttpError(
      409,
      `Your cart already contains items from restaurant ${cart.restaurantId}. Clear your cart before adding items from ${restaurant.id}.`
    );
  }

  const nextItems = cart.items.map((item) => ({
    dishId: item.dishId,
    quantity: item.quantity,
  }));
  const existingIdx = nextItems.findIndex((i) => i.dishId === dish.id);

  if (existingIdx >= 0) {
    const updatedQty = nextItems[existingIdx].quantity + quantity;
    if (updatedQty > MAX_ITEM_QUANTITY) {
      throw createHttpError(
        400,
        `Total quantity for "${dish.name}" cannot exceed ${MAX_ITEM_QUANTITY}`
      );
    }
    nextItems[existingIdx].quantity = updatedQty;
  } else {
    nextItems.push({ dishId: dish.id, quantity });
  }

  // Calculate total from database prices only and enforce budget
  const allDishes = await Dish.find({
    id: { $in: nextItems.map((i) => i.dishId) },
  }).lean();
  const dishMap = new Map(allDishes.map((d) => [d.id, d]));

  let projectedTotal = 0;
  for (const item of nextItems) {
    const dbDish = dishMap.get(item.dishId);
    if (!dbDish) {
      throw createHttpError(400, `Dish "${item.dishId}" no longer exists`);
    }
    projectedTotal += dbDish.price * item.quantity;
  }

  if (typeof user.budget === 'number' && projectedTotal > user.budget) {
    throw createHttpError(
      400,
      `Cart total (₹${projectedTotal}) exceeds your budget of ₹${user.budget}`
    );
  }

  cart.restaurantId = restaurant.id;
  cart.items = nextItems;
  cart.version += 1;
  await cart.save();

  await invalidateUserConfirmations(user._id);
  return buildCartView(cart, user, now);
}

export async function updateCartItem(user, dishId, quantity, options = {}) {
  validateQuantity(quantity);
  const now = options.now || new Date();

  const cart = await Cart.findOne({ userId: user._id });
  if (!cart || cart.items.length === 0) {
    throw createHttpError(404, 'Cart is empty');
  }

  const idx = cart.items.findIndex((i) => i.dishId === dishId);
  if (idx < 0) {
    throw createHttpError(404, `Dish "${dishId}" is not in your cart`);
  }

  const restaurant = await Restaurant.findOne({ id: cart.restaurantId }).lean();
  const cityCheck = checkDeliveryCity(restaurant, user);
  if (!cityCheck.allowed) {
    throw createHttpError(400, cityCheck.reason);
  }
  const availability = checkRestaurantAvailability(restaurant, now);
  if (!availability.available) {
    throw createHttpError(400, availability.reason);
  }

  const nextItems = cart.items.map((item, i) => ({
    dishId: item.dishId,
    quantity: i === idx ? quantity : item.quantity,
  }));

  const allDishes = await Dish.find({
    id: { $in: nextItems.map((i) => i.dishId) },
  }).lean();
  const dishMap = new Map(allDishes.map((d) => [d.id, d]));

  let projectedTotal = 0;
  for (const item of nextItems) {
    const dbDish = dishMap.get(item.dishId);
    if (!dbDish) {
      throw createHttpError(400, `Dish "${item.dishId}" no longer exists`);
    }
    const safety = evaluateDishSafety(dbDish, {
      diet: user.diet,
      allergens: user.allergens,
    });
    if (!safety.safe) {
      throw createHttpError(400, safety.reason);
    }
    projectedTotal += dbDish.price * item.quantity;
  }

  if (typeof user.budget === 'number' && projectedTotal > user.budget) {
    throw createHttpError(
      400,
      `Cart total (₹${projectedTotal}) exceeds your budget of ₹${user.budget}`
    );
  }

  cart.items = nextItems;
  cart.version += 1;
  await cart.save();

  await invalidateUserConfirmations(user._id);
  return buildCartView(cart, user, now);
}

export async function removeCartItem(user, dishId, options = {}) {
  const now = options.now || new Date();
  const cart = await Cart.findOne({ userId: user._id });
  if (!cart || cart.items.length === 0) {
    throw createHttpError(404, 'Cart is empty');
  }

  const nextItems = cart.items.filter((i) => i.dishId !== dishId);
  if (nextItems.length === cart.items.length) {
    throw createHttpError(404, `Dish "${dishId}" is not in your cart`);
  }

  cart.items = nextItems;
  if (nextItems.length === 0) {
    cart.restaurantId = null;
  }
  cart.version += 1;
  await cart.save();

  await invalidateUserConfirmations(user._id);
  return buildCartView(cart, user, now);
}

export async function clearCart(user, options = {}) {
  const now = options.now || new Date();
  let cart = await Cart.findOne({ userId: user._id });
  if (!cart) {
    return buildCartView(null, user, now);
  }

  cart.restaurantId = null;
  cart.items = [];
  cart.version += 1;
  await cart.save();

  await invalidateUserConfirmations(user._id);
  return buildCartView(cart, user, now);
}
