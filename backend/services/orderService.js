import crypto from 'node:crypto';
import mongoose from 'mongoose';
import Cart from '../models/Cart.js';
import Confirmation from '../models/Confirmation.js';
import Dish from '../models/Dish.js';
import Order from '../models/Order.js';
import Restaurant from '../models/Restaurant.js';
import {
  checkDeliveryCity,
  checkRestaurantAvailability,
  createHttpError,
  estimateDeliveryEta,
  evaluateDishSafety,
} from './safetyService.js';

const CONFIRMATION_TTL_MS = 5 * 60 * 1000; // 5 minutes
const HIGH_VALUE_THRESHOLD = 2000; // ₹2000 requires second confirmation challenge

const LIFECYCLE_STAGES = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

function getStepSeconds() {
  const val = Number(process.env.ORDER_STEP_SECONDS);
  return Number.isFinite(val) && val > 0 ? val : 15;
}

function resolveDeliveryAddress(user, explicitAddress) {
  const raw = explicitAddress !== undefined ? explicitAddress : user.address;
  const address = typeof raw === 'string' ? raw.trim() : '';
  if (!address) {
    throw createHttpError(
      400,
      'A delivery address is required in your profile or in the request'
    );
  }
  return address;
}

function computeFingerprint({
  userId,
  restaurantId,
  items,
  total,
  deliveryAddress,
  diet,
  allergens,
  budget,
}) {
  const sortedItems = [...items]
    .sort((a, b) => a.dishId.localeCompare(b.dishId))
    .map((i) => ({ dishId: i.dishId, quantity: i.quantity, price: i.price }));
  const payload = JSON.stringify({
    userId: userId.toString(),
    restaurantId,
    items: sortedItems,
    total,
    deliveryAddress,
    diet,
    allergens: [...(allergens || [])].sort(),
    budget,
  });
  return crypto.createHash('sha256').update(payload).digest('hex');
}

async function revalidateCartForOrder(user, deliveryAddress, now = new Date()) {
  const cart = await Cart.findOne({ userId: user._id });
  if (!cart || !cart.items || cart.items.length === 0) {
    throw createHttpError(400, 'Cart is empty');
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

  const dishIds = cart.items.map((i) => i.dishId);
  const dishes = await Dish.find({ id: { $in: dishIds } }).lean();
  const dishMap = new Map(dishes.map((d) => [d.id, d]));

  let total = 0;
  let maxPrep = 0;
  const snapshotItems = [];

  for (const item of cart.items) {
    const dish = dishMap.get(item.dishId);
    if (!dish || dish.restaurant_id !== restaurant.id) {
      throw createHttpError(400, `Dish "${item.dishId}" is no longer available at ${restaurant.id}`);
    }

    const safety = evaluateDishSafety(dish, {
      diet: user.diet,
      allergens: user.allergens,
    });
    if (!safety.safe) {
      throw createHttpError(400, safety.reason);
    }

    const subtotal = dish.price * item.quantity;
    total += subtotal;
    if (dish.prep_minutes > maxPrep) {
      maxPrep = dish.prep_minutes;
    }

    snapshotItems.push({
      dishId: dish.id,
      name: dish.name,
      price: dish.price,
      quantity: item.quantity,
      subtotal,
    });
  }

  if (typeof user.budget === 'number' && total > user.budget) {
    throw createHttpError(
      400,
      `Order total (₹${total}) exceeds your budget of ₹${user.budget}`
    );
  }

  const eta = estimateDeliveryEta(restaurant, maxPrep || 15, user);
  const fingerprint = computeFingerprint({
    userId: user._id,
    restaurantId: restaurant.id,
    items: snapshotItems,
    total,
    deliveryAddress,
    diet: user.diet,
    allergens: user.allergens,
    budget: user.budget,
  });

  return {
    cart,
    restaurant,
    items: snapshotItems,
    total,
    eta,
    fingerprint,
  };
}

export async function previewOrder(user, body = {}, options = {}) {
  const now = options.now || new Date();
  const deliveryAddress = resolveDeliveryAddress(user, body.deliveryAddress);

  const { cart, restaurant, items, total, eta, fingerprint } =
    await revalidateCartForOrder(user, deliveryAddress, now);

  const confirmationId = `CNF-${crypto.randomBytes(16).toString('hex')}`;
  const requiresSecondConfirmation = total > HIGH_VALUE_THRESHOLD;
  const highValueConfirmationId = requiresSecondConfirmation
    ? `HV-${crypto.randomBytes(16).toString('hex')}`
    : null;
  const expiresAt = new Date(now.getTime() + CONFIRMATION_TTL_MS);

  await Confirmation.create({
    confirmationId,
    highValueConfirmationId,
    requiresSecondConfirmation,
    userId: user._id,
    restaurantId: restaurant.id,
    cartVersion: cart.version,
    cartSnapshot: items,
    cartFingerprint: fingerprint,
    deliveryAddress,
    etaMinutes: eta.etaMinutes,
    total,
    expiresAt,
    used: false,
  });

  return {
    confirmationId,
    requiresSecondConfirmation,
    highValueConfirmationId,
    expiresAt: expiresAt.toISOString(),
    restaurantId: restaurant.id,
    restaurantName: restaurant.name,
    items,
    total,
    deliveryAddress,
    etaMinutes: eta.etaMinutes,
    etaIsEstimated: eta.isEstimated,
  };
}

export async function placeOrder(user, body = {}, options = {}) {
  const now = options.now || new Date();
  const { confirmationId, highValueConfirmationId } = body || {};

  if (!confirmationId || typeof confirmationId !== 'string') {
    throw createHttpError(400, 'A valid confirmationId is required');
  }

  // Look up confirmation bound strictly to this user first
  const existing = await Confirmation.findOne({ confirmationId });
  if (!existing) {
    throw createHttpError(400, 'Invalid confirmationId');
  }
  if (existing.userId.toString() !== user._id.toString()) {
    throw createHttpError(403, 'Confirmation does not belong to the authenticated user');
  }
  if (existing.used) {
    throw createHttpError(409, 'Confirmation has already been used or invalidated');
  }
  if (existing.expiresAt <= now) {
    throw createHttpError(400, 'Confirmation has expired');
  }

  // Enforce server-issued second confirmation challenge for high-value orders
  if (existing.requiresSecondConfirmation) {
    if (
      !highValueConfirmationId ||
      highValueConfirmationId !== existing.highValueConfirmationId
    ) {
      throw createHttpError(
        400,
        'Orders above ₹2000 require the server-issued highValueConfirmationId'
      );
    }
  }

  // Revalidate cart, user preferences, address, restaurant availability, and budget
  const deliveryAddress =
    body.deliveryAddress !== undefined
      ? resolveDeliveryAddress(user, body.deliveryAddress)
      : existing.deliveryAddress;

  if (deliveryAddress !== existing.deliveryAddress) {
    throw createHttpError(
      409,
      'Delivery address changed since order preview. Please preview again.'
    );
  }

  const { cart, restaurant, items, total, fingerprint } =
    await revalidateCartForOrder(user, deliveryAddress, now);

  if (cart.version !== existing.cartVersion) {
    throw createHttpError(
      409,
      'Cart was modified since order preview. Please preview again.'
    );
  }

  if (total !== existing.total || fingerprint !== existing.cartFingerprint) {
    throw createHttpError(
      409,
      'Cart contents, prices, or preferences changed since preview. Please preview again.'
    );
  }

  // Run confirmation claim, order creation, and cart clearing in one MongoDB transaction
  // so partial failures roll back cleanly and concurrent reuse cannot create duplicate orders.
  const session = await mongoose.startSession();
  let order;

  try {
    await session.withTransaction(async () => {
      // Atomically claim the confirmation inside the transaction
      const claimed = await Confirmation.findOneAndUpdate(
        {
          confirmationId,
          userId: user._id,
          used: false,
          expiresAt: { $gt: now },
        },
        { $set: { used: true } },
        { returnDocument: 'before', session }
      );

      if (!claimed) {
        throw createHttpError(409, 'Confirmation has already been used or expired');
      }

      // Re-check cart version inside the transaction to prevent concurrent cart mutation races
      const txCart = await Cart.findOne({ userId: user._id }).session(session);
      if (!txCart || txCart.version !== existing.cartVersion || txCart.items.length === 0) {
        throw createHttpError(
          409,
          'Cart was modified since order preview. Please preview again.'
        );
      }

      const [createdOrder] = await Order.create(
        [
          {
            userId: user._id,
            restaurantId: restaurant.id,
            items: items.map(({ dishId, name, price, quantity }) => ({
              dishId,
              name,
              price,
              quantity,
            })),
            total,
            deliveryAddress,
            status: 'PLACED',
            statusHistory: [{ status: 'PLACED', updatedAt: now }],
          },
        ],
        { session }
      );
      order = createdOrder;

      // Clear cart atomically inside the same transaction
      txCart.restaurantId = null;
      txCart.items = [];
      txCart.version += 1;
      await txCart.save({ session });

      // Invalidate any other unused confirmations for this user
      await Confirmation.updateMany(
        { userId: user._id, used: false },
        { $set: { used: true } },
        { session }
      );

      // Optional hook used only by transaction rollback tests
      if (typeof options.onBeforeCommit === 'function') {
        await options.onBeforeCommit({ order: createdOrder, session });
      }
    });
  } finally {
    await session.endSession();
  }

  return {
    orderId: order._id.toString(),
    restaurantId: order.restaurantId,
    restaurantName: restaurant.name,
    items: order.items,
    total: order.total,
    deliveryAddress: order.deliveryAddress,
    status: order.status,
    statusHistory: order.statusHistory,
    createdAt: order.createdAt,
  };
}

/**
 * Timestamp-based lifecycle simulator.
 * Persists elapsed transitions when tracking is requested; never changes terminal states.
 */
export async function syncOrderLifecycle(order, now = new Date()) {
  if (!order) return null;
  if (order.status === 'CANCELLED' || order.status === 'DELIVERED') {
    return order;
  }

  const stepMs = getStepSeconds() * 1000;
  const elapsedMs = Math.max(0, now.getTime() - new Date(order.createdAt).getTime());
  const targetIndex = Math.min(
    LIFECYCLE_STAGES.length - 1,
    Math.floor(elapsedMs / stepMs)
  );
  const currentIndex = LIFECYCLE_STAGES.indexOf(order.status);

  if (targetIndex > currentIndex) {
    const newEntries = [];
    for (let i = currentIndex + 1; i <= targetIndex; i += 1) {
      newEntries.push({
        status: LIFECYCLE_STAGES[i],
        updatedAt: new Date(new Date(order.createdAt).getTime() + i * stepMs),
      });
    }
    order.status = LIFECYCLE_STAGES[targetIndex];
    order.statusHistory.push(...newEntries);
    await order.save();
  }

  return order;
}

function formatOrder(order) {
  return {
    orderId: order._id.toString(),
    restaurantId: order.restaurantId,
    items: order.items,
    total: order.total,
    deliveryAddress: order.deliveryAddress,
    status: order.status,
    statusHistory: order.statusHistory,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}

export async function listOrders(user, options = {}) {
  const now = options.now || new Date();
  const orders = await Order.find({ userId: user._id }).sort({ createdAt: -1 });
  const results = [];
  for (const order of orders) {
    await syncOrderLifecycle(order, now);
    results.push(formatOrder(order));
  }
  return { orders: results };
}

export async function getOrderById(user, orderId, options = {}) {
  const now = options.now || new Date();
  let order;
  try {
    order = await Order.findById(orderId);
  } catch {
    throw createHttpError(404, 'Order not found');
  }

  if (!order) {
    throw createHttpError(404, 'Order not found');
  }
  if (order.userId.toString() !== user._id.toString()) {
    throw createHttpError(403, 'You do not have access to this order');
  }

  await syncOrderLifecycle(order, now);
  return formatOrder(order);
}

export async function cancelOrder(user, orderId, options = {}) {
  const now = options.now || new Date();
  let order;
  try {
    order = await Order.findById(orderId);
  } catch {
    throw createHttpError(404, 'Order not found');
  }

  if (!order) {
    throw createHttpError(404, 'Order not found');
  }
  if (order.userId.toString() !== user._id.toString()) {
    throw createHttpError(403, 'You do not have access to this order');
  }

  await syncOrderLifecycle(order, now);

  // Repeated cancellation is safe and idempotent
  if (order.status === 'CANCELLED') {
    return formatOrder(order);
  }

  if (!['PLACED', 'ACCEPTED'].includes(order.status)) {
    throw createHttpError(
      400,
      `Order cannot be cancelled while in "${order.status}" status`
    );
  }

  order.status = 'CANCELLED';
  order.statusHistory.push({ status: 'CANCELLED', updatedAt: now });
  await order.save();

  return formatOrder(order);
}
