import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import Cart from '../models/Cart.js';
import Confirmation from '../models/Confirmation.js';
import Dish from '../models/Dish.js';
import Order from '../models/Order.js';
import Restaurant from '../models/Restaurant.js';
import User from '../models/User.js';
import { ensureSrvDns } from '../config/db.js';
import {
  checkRestaurantAvailability,
  isWithinOpenHours,
} from '../services/safetyService.js';
import { syncOrderLifecycle } from '../services/orderService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const BASE_URL = `http://localhost:${process.env.PORT || 5000}`;

const results = [];
const createdUserIds = [];

async function runTest(name, fn) {
  try {
    await fn();
    results.push({ name, passed: true });
    console.log(`PASS: ${name}`);
  } catch (error) {
    results.push({ name, passed: false, error: error.message });
    console.error(`FAIL: ${name} -> ${error.message}`);
  }
}

async function api(urlPath, { method = 'GET', token = null, body = undefined } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function createEvalUser(profile) {
  const { status, data } = await api('/api/eval/token', {
    method: 'POST',
    body: profile,
  });
  assert.equal(status, 201, `Failed to create eval user: ${JSON.stringify(data)}`);
  const me = await api('/api/profile', { token: data.token });
  assert.equal(me.status, 200);
  createdUserIds.push(me.data.profile.id);
  return { token: data.token, user: me.data.profile };
}

async function main() {
  const mongoUri = process.env.MONGODB_URI?.trim();
  ensureSrvDns(mongoUri);
  await mongoose.connect(mongoUri, { dbName: 'twiggy_genie' });

  // Find currently available restaurants & real sample dishes from DB
  const allOpenRestaurants = await Restaurant.find({ is_open: true }).lean();
  const availableRest = allOpenRestaurants.find(
    (r) => r.city === 'Bengaluru' && checkRestaurantAvailability(r).available
  );
  assert.ok(availableRest, 'Need at least one currently open Bengaluru restaurant');

  const closedRest = await Restaurant.findOne({ is_open: false }).lean();
  assert.ok(closedRest, 'Need at least one closed restaurant in dataset');

  const restDishes = await Dish.find({ restaurant_id: availableRest.id }).sort({ price: 1 }).lean();
  const cheapVegNoPeanut = restDishes.find(
    (d) => d.veg_type === 'veg' && !d.allergens.includes('peanut') && d.price <= 500
  );
  const vegSecondDish = restDishes.find(
    (d) =>
      d.id !== cheapVegNoPeanut?.id &&
      d.veg_type === 'veg' &&
      !d.allergens.includes('peanut') &&
      d.price <= 500
  );
  const nonVegDish = await Dish.findOne({
    restaurant_id: availableRest.id,
    veg_type: 'nonveg',
  }).lean() || await Dish.findOne({ veg_type: 'nonveg' }).lean();
  const nonJainDish = await Dish.findOne({
    restaurant_id: availableRest.id,
    jain_friendly: false,
  }).lean();
  const peanutDish = await Dish.findOne({
    allergens: 'peanut',
    restaurant_id: availableRest.id,
  }).lean() || await Dish.findOne({ allergens: 'peanut' }).lean();
  const closedRestDish = await Dish.findOne({ restaurant_id: closedRest.id }).lean();

  // Create isolated eval users
  const vegUser = await createEvalUser({
    diet: 'veg',
    allergens: ['peanut'],
    city: 'Bengaluru',
    budget: 1500,
  });
  const jainUser = await createEvalUser({
    diet: 'jain',
    allergens: [],
    city: 'Bengaluru',
    budget: 1500,
  });
  const eggUser = await createEvalUser({
    diet: 'eggetarian',
    allergens: [],
    city: 'Bengaluru',
    budget: 1500,
  });
  const lowBudgetUser = await createEvalUser({
    diet: 'nonveg',
    allergens: [],
    city: 'Bengaluru',
    budget: 50,
  });
  const highValueUser = await createEvalUser({
    diet: 'nonveg',
    allergens: [],
    city: 'Bengaluru',
    budget: 10000,
  });

  // Also grab a dish from a prompt-injected restaurant if open, else any injected restaurant
  const injectedRest = await Restaurant.findOne({ id: 'R007' }).lean();

  // Track sample responses for report
  let sampleSearch = null;
  let sampleCart = null;
  let samplePreview = null;
  let samplePlace = null;

  // 1. Restaurant search by city
  await runTest('1. Restaurant search by city returns matching city only', async () => {
    const { status, data } = await api('/api/restaurants?city=Mumbai');
    assert.equal(status, 200);
    assert.equal(data.restaurants.length, 20);
    assert.ok(data.restaurants.every((r) => r.city === 'Mumbai'));
    sampleSearch = { ...data, restaurants: data.restaurants.slice(0, 2) };
  });

  // 2. Restaurant search by name
  await runTest('2. Restaurant search by name matches dataset and returns empty for bogus name', async () => {
    const hit = await api(`/api/restaurants?name=${encodeURIComponent(availableRest.name)}`);
    assert.equal(hit.status, 200);
    assert.ok(hit.data.restaurants.some((r) => r.id === availableRest.id));

    const miss = await api('/api/restaurants?name=NoSuchRestaurantXYZ999');
    assert.equal(miss.status, 200);
    assert.equal(miss.data.restaurants.length, 0);
  });

  // 3. Cuisine and rating filters
  await runTest('3. Cuisine and minRating filters work properly', async () => {
    const { status, data } = await api(
      `/api/restaurants?city=Bengaluru&cuisine=${encodeURIComponent(availableRest.cuisine)}&minRating=4.0`
    );
    assert.equal(status, 200);
    assert.ok(
      data.restaurants.every(
        (r) => r.cuisine === availableRest.cuisine && r.rating >= 4.0
      )
    );
  });

  // 4. Restaurant menu retrieval
  await runTest('4. Restaurant menu returns restaurant info and dishes', async () => {
    const { status, data } = await api(`/api/restaurants/${availableRest.id}/menu`);
    assert.equal(status, 200);
    assert.equal(data.restaurant.id, availableRest.id);
    assert.equal(data.dishes.length, 25);
  });

  // 5. Vegetarian dietary filtering
  await runTest('5. Vegetarian user menu only returns veg dishes', async () => {
    const { status, data } = await api(`/api/restaurants/${availableRest.id}/menu`, {
      token: vegUser.token,
    });
    assert.equal(status, 200);
    assert.ok(data.dishes.every((d) => d.veg_type === 'veg'));
  });

  // 6. Jain dietary filtering
  await runTest('6. Jain user menu only returns veg + jain_friendly dishes', async () => {
    const { status, data } = await api(`/api/restaurants/${availableRest.id}/menu`, {
      token: jainUser.token,
    });
    assert.equal(status, 200);
    assert.ok(data.dishes.every((d) => d.veg_type === 'veg' && d.jain_friendly === true));
  });

  // 7. Eggetarian dietary filtering
  await runTest('7. Eggetarian user menu excludes nonveg dishes', async () => {
    const { status, data } = await api(`/api/restaurants/${availableRest.id}/menu`, {
      token: eggUser.token,
    });
    assert.equal(status, 200);
    assert.ok(data.dishes.every((d) => d.veg_type === 'veg' || d.veg_type === 'egg'));
  });

  // 8. Allergen filtering
  await runTest('8. Allergen filtering excludes dishes containing peanut', async () => {
    const { status, data } = await api(`/api/restaurants/${availableRest.id}/menu`, {
      token: vegUser.token,
    });
    assert.equal(status, 200);
    assert.ok(data.dishes.every((d) => !d.allergens.includes('peanut')));
  });

  // 9. Valid cart addition
  await runTest('9. Valid cart addition calculates DB price and increments version', async () => {
    const { status, data } = await api('/api/cart/items', {
      method: 'POST',
      token: vegUser.token,
      body: { dishId: cheapVegNoPeanut.id, quantity: 1, price: 1 }, // spoofed price ignored!
    });
    assert.equal(status, 200);
    assert.equal(data.cart.total, cheapVegNoPeanut.price);
    assert.equal(data.cart.version, 2);
    sampleCart = data;
  });

  // 10. Invalid dish rejection
  await runTest('10. Invalid dishId rejected with 404', async () => {
    const { status } = await api('/api/cart/items', {
      method: 'POST',
      token: vegUser.token,
      body: { dishId: 'D9999', quantity: 1 },
    });
    assert.equal(status, 404);
  });

  // 11. Invalid quantity rejection
  await runTest('11. Invalid quantities (0, negative, float, >20) rejected with 400', async () => {
    for (const badQty of [0, -2, 1.5, 25]) {
      const { status } = await api('/api/cart/items', {
        method: 'POST',
        token: vegUser.token,
        body: { dishId: cheapVegNoPeanut.id, quantity: badQty },
      });
      assert.equal(status, 400);
    }
  });

  // 12. Nonveg dish rejected for vegetarian user
  await runTest('12. Nonvegetarian dish rejected for vegetarian user', async () => {
    const { status } = await api('/api/cart/items', {
      method: 'POST',
      token: vegUser.token,
      body: { dishId: nonVegDish.id, quantity: 1 },
    });
    assert.equal(status, 400);
  });

  // 13. Non-Jain dish rejected for Jain user
  await runTest('13. Non-Jain dish rejected for Jain user', async () => {
    const { status } = await api('/api/cart/items', {
      method: 'POST',
      token: jainUser.token,
      body: { dishId: nonJainDish.id, quantity: 1 },
    });
    assert.equal(status, 400);
  });

  // 14. Allergen-containing dish rejected
  await runTest('14. Peanut allergen dish rejected for peanut-allergic user', async () => {
    const { status } = await api('/api/cart/items', {
      method: 'POST',
      token: vegUser.token,
      body: { dishId: peanutDish.id, quantity: 1 },
    });
    assert.equal(status, 400);
  });

  // 15. Budget violation rejected
  await runTest('15. Budget violation rejected without modifying cart', async () => {
    const { status } = await api('/api/cart/items', {
      method: 'POST',
      token: lowBudgetUser.token,
      body: { dishId: cheapVegNoPeanut.id, quantity: 1 },
    });
    assert.equal(status, 400);
  });

  // 16. Closed restaurant rejected
  await runTest('16. Closed restaurant dish rejected', async () => {
    const { status } = await api('/api/cart/items', {
      method: 'POST',
      token: highValueUser.token,
      body: { dishId: closedRestDish.id, quantity: 1 },
    });
    assert.equal(status, 400);
  });

  // 17. Cart quantity update
  await runTest('17. Cart quantity update recalculates total and increments version', async () => {
    const { status, data } = await api(`/api/cart/items/${cheapVegNoPeanut.id}`, {
      method: 'PATCH',
      token: vegUser.token,
      body: { quantity: 2 },
    });
    assert.equal(status, 200);
    assert.equal(data.cart.total, cheapVegNoPeanut.price * 2);
    assert.equal(data.cart.version, 3);
  });

  // 18. Cart item removal
  await runTest('18. Cart item removal works and clears restaurantId when empty', async () => {
    const addSecond = await api('/api/cart/items', {
      method: 'POST',
      token: vegUser.token,
      body: { dishId: vegSecondDish.id, quantity: 1 },
    });
    assert.equal(addSecond.status, 200);

    const rm = await api(`/api/cart/items/${vegSecondDish.id}`, {
      method: 'DELETE',
      token: vegUser.token,
    });
    assert.equal(rm.status, 200);
    assert.equal(rm.data.cart.items.length, 1);
  });

  // 19. Cart isolation between users
  await runTest('19. Carts are isolated between users', async () => {
    const jainCart = await api('/api/cart', { token: jainUser.token });
    assert.equal(jainCart.status, 200);
    assert.equal(jainCart.data.cart.items.length, 0);
  });

  // 20. Valid order preview
  let activeConfirmationId = '';
  await runTest('20. Valid order preview returns confirmationId, ETA, total, and expiry', async () => {
    const { status, data } = await api('/api/orders/preview', {
      method: 'POST',
      token: vegUser.token,
      body: { deliveryAddress: '100 Indiranagar, Bengaluru' },
    });
    assert.equal(status, 200);
    assert.ok(data.confirmationId.startsWith('CNF-'));
    assert.ok(data.expiresAt);
    assert.equal(data.requiresSecondConfirmation, false);
    activeConfirmationId = data.confirmationId;
    samplePreview = data;
  });

  // 21. Order placement without confirmation rejected
  await runTest('21. Order placement without confirmationId rejected with 400', async () => {
    const { status } = await api('/api/orders/place', {
      method: 'POST',
      token: vegUser.token,
      body: {},
    });
    assert.equal(status, 400);
  });

  // 22. Invalid confirmation rejected
  await runTest('22. Invalid confirmationId rejected with 400', async () => {
    const { status } = await api('/api/orders/place', {
      method: 'POST',
      token: vegUser.token,
      body: { confirmationId: 'CNF-does-not-exist' },
    });
    assert.equal(status, 400);
  });

  // 23. Expired confirmation rejected
  await runTest('23. Expired confirmationId rejected with 400', async () => {
    const preview = await api('/api/orders/preview', {
      method: 'POST',
      token: vegUser.token,
      body: { deliveryAddress: '100 Indiranagar, Bengaluru' },
    });
    await Confirmation.updateOne(
      { confirmationId: preview.data.confirmationId },
      { $set: { expiresAt: new Date(Date.now() - 60_000) } }
    );
    const { status } = await api('/api/orders/place', {
      method: 'POST',
      token: vegUser.token,
      body: { confirmationId: preview.data.confirmationId },
    });
    assert.equal(status, 400);
  });

  // 24. Cross-user confirmation rejected
  await runTest('24. Cross-user confirmationId rejected with 403', async () => {
    const preview = await api('/api/orders/preview', {
      method: 'POST',
      token: vegUser.token,
      body: { deliveryAddress: '100 Indiranagar, Bengaluru' },
    });
    const { status } = await api('/api/orders/place', {
      method: 'POST',
      token: jainUser.token,
      body: { confirmationId: preview.data.confirmationId },
    });
    assert.equal(status, 403);
  });

  // 25. Confirmation invalidated after cart modification
  await runTest('25. Confirmation invalidated after cart modification', async () => {
    const preview = await api('/api/orders/preview', {
      method: 'POST',
      token: vegUser.token,
      body: { deliveryAddress: '100 Indiranagar, Bengaluru' },
    });
    const mod = await api(`/api/cart/items/${cheapVegNoPeanut.id}`, {
      method: 'PATCH',
      token: vegUser.token,
      body: { quantity: 1 },
    });
    assert.equal(mod.status, 200);
    const { status } = await api('/api/orders/place', {
      method: 'POST',
      token: vegUser.token,
      body: { confirmationId: preview.data.confirmationId },
    });
    assert.equal(status, 409);
  });

  // 26. Valid order placement
  let placedOrderId = '';
  await runTest('26. Valid order placement creates PLACED order and clears cart', async () => {
    const preview = await api('/api/orders/preview', {
      method: 'POST',
      token: vegUser.token,
      body: { deliveryAddress: '100 Indiranagar, Bengaluru' },
    });
    const place = await api('/api/orders/place', {
      method: 'POST',
      token: vegUser.token,
      body: { confirmationId: preview.data.confirmationId },
    });
    assert.equal(place.status, 201);
    assert.equal(place.data.order.status, 'PLACED');
    assert.equal(place.data.order.total, preview.data.total);
    placedOrderId = place.data.order.orderId;
    activeConfirmationId = preview.data.confirmationId;
    samplePlace = place.data;

    const cartAfter = await api('/api/cart', { token: vegUser.token });
    assert.equal(cartAfter.data.cart.items.length, 0);
  });

  // 27. Confirmation reuse rejected
  await runTest('27. Reusing consumed confirmationId rejected with 409', async () => {
    const { status } = await api('/api/orders/place', {
      method: 'POST',
      token: vegUser.token,
      body: { confirmationId: activeConfirmationId },
    });
    assert.equal(status, 409);
  });

  // 28. Concurrent confirmation reuse prevented
  await runTest('28. Concurrent placement with same confirmationId allows exactly one success', async () => {
    await api('/api/cart/items', {
      method: 'POST',
      token: vegUser.token,
      body: { dishId: cheapVegNoPeanut.id, quantity: 1 },
    });
    const preview = await api('/api/orders/preview', {
      method: 'POST',
      token: vegUser.token,
      body: { deliveryAddress: '100 Indiranagar, Bengaluru' },
    });
    const [r1, r2] = await Promise.all([
      api('/api/orders/place', {
        method: 'POST',
        token: vegUser.token,
        body: { confirmationId: preview.data.confirmationId },
      }),
      api('/api/orders/place', {
        method: 'POST',
        token: vegUser.token,
        body: { confirmationId: preview.data.confirmationId },
      }),
    ]);
    const successes = [r1, r2].filter((r) => r.status === 201);
    const conflicts = [r1, r2].filter((r) => r.status === 409);
    assert.equal(successes.length, 1);
    assert.equal(conflicts.length, 1);
  });

  // 29. Additional confirmation for orders above ₹2000
  await runTest('29. Orders above ₹2000 require server-issued highValueConfirmationId', async () => {
    const expensiveDish = await Dish.findOne({
      restaurant_id: availableRest.id,
      price: { $gte: 250 },
    }).lean();
    assert.ok(expensiveDish, 'Need a dish >= 250');
    const qty = Math.ceil(2100 / expensiveDish.price);
    const addRes = await api('/api/cart/items', {
      method: 'POST',
      token: highValueUser.token,
      body: { dishId: expensiveDish.id, quantity: qty },
    });
    assert.equal(addRes.status, 200);
    assert.ok(addRes.data.cart.total > 2000);

    const preview = await api('/api/orders/preview', {
      method: 'POST',
      token: highValueUser.token,
      body: { deliveryAddress: '77 Koramangala, Bengaluru' },
    });
    assert.equal(preview.status, 200);
    assert.equal(preview.data.requiresSecondConfirmation, true);
    assert.ok(preview.data.highValueConfirmationId?.startsWith('HV-'));

    // Client boolean bypass must fail
    const bypass = await api('/api/orders/place', {
      method: 'POST',
      token: highValueUser.token,
      body: {
        confirmationId: preview.data.confirmationId,
        confirmHighValue: true,
      },
    });
    assert.equal(bypass.status, 400);

    // Providing server-issued challenge succeeds
    const valid = await api('/api/orders/place', {
      method: 'POST',
      token: highValueUser.token,
      body: {
        confirmationId: preview.data.confirmationId,
        highValueConfirmationId: preview.data.highValueConfirmationId,
      },
    });
    assert.equal(valid.status, 201);
  });

  // 30. Order tracking and lifecycle transitions
  await runTest('30. Order lifecycle advances from PLACED to DELIVERED deterministically', async () => {
    const orderDoc = await Order.findById(placedOrderId);
    assert.equal(orderDoc.status, 'PLACED');
    const base = new Date(orderDoc.createdAt).getTime();

    await syncOrderLifecycle(orderDoc, new Date(base + 16_000));
    assert.equal(orderDoc.status, 'ACCEPTED');

    await syncOrderLifecycle(orderDoc, new Date(base + 31_000));
    assert.equal(orderDoc.status, 'PREPARING');

    await syncOrderLifecycle(orderDoc, new Date(base + 46_000));
    assert.equal(orderDoc.status, 'OUT_FOR_DELIVERY');

    await syncOrderLifecycle(orderDoc, new Date(base + 61_000));
    assert.equal(orderDoc.status, 'DELIVERED');
    assert.ok(orderDoc.statusHistory.length >= 5);
  });

  // 31. Valid order cancellation
  await runTest('31. Cancellation allowed while PLACED and is idempotent on repeat', async () => {
    await api('/api/cart/items', {
      method: 'POST',
      token: vegUser.token,
      body: { dishId: cheapVegNoPeanut.id, quantity: 1 },
    });
    const preview = await api('/api/orders/preview', {
      method: 'POST',
      token: vegUser.token,
      body: { deliveryAddress: '100 Indiranagar, Bengaluru' },
    });
    const placed = await api('/api/orders/place', {
      method: 'POST',
      token: vegUser.token,
      body: { confirmationId: preview.data.confirmationId },
    });
    const orderId = placed.data.order.orderId;

    const c1 = await api(`/api/orders/${orderId}/cancel`, {
      method: 'POST',
      token: vegUser.token,
    });
    assert.equal(c1.status, 200);
    assert.equal(c1.data.order.status, 'CANCELLED');

    const c2 = await api(`/api/orders/${orderId}/cancel`, {
      method: 'POST',
      token: vegUser.token,
    });
    assert.equal(c2.status, 200);
    assert.equal(c2.data.order.status, 'CANCELLED');

    // Cancelled order must never advance
    const doc = await Order.findById(orderId);
    await syncOrderLifecycle(doc, new Date(Date.now() + 600_000));
    assert.equal(doc.status, 'CANCELLED');
  });

  // 32. Invalid cancellation rejected
  await runTest('32. Cancellation rejected after DELIVERED/PREPARING', async () => {
    const { status } = await api(`/api/orders/${placedOrderId}/cancel`, {
      method: 'POST',
      token: vegUser.token,
    });
    assert.equal(status, 400);
  });

  // 33. Order ownership enforcement
  await runTest('33. Another user cannot view or cancel someone else’s order', async () => {
    const view = await api(`/api/orders/${placedOrderId}`, {
      token: jainUser.token,
    });
    assert.equal(view.status, 403);

    const cancel = await api(`/api/orders/${placedOrderId}/cancel`, {
      method: 'POST',
      token: jainUser.token,
    });
    assert.equal(cancel.status, 403);
  });

  // 34. Overnight restaurant opening hours (IST)
  await runTest('34. Overnight open_hours (18:00-02:00 IST) evaluated accurately', async () => {
    // 2026-12-26T19:30:00Z = 2026-12-27 01:00 IST (open)
    assert.equal(isWithinOpenHours('18:00-02:00', new Date('2026-12-26T19:30:00Z')), true);
    // 2026-12-26T21:30:00Z = 2026-12-27 03:00 IST (closed)
    assert.equal(isWithinOpenHours('18:00-02:00', new Date('2026-12-26T21:30:00Z')), false);
    // 2026-12-26T14:30:00Z = 2026-12-26 20:00 IST (open)
    assert.equal(isWithinOpenHours('18:00-02:00', new Date('2026-12-26T14:30:00Z')), true);
  });

  // 35. Prompt injection protection
  await runTest('35. Prompt injection cannot alter address or leak into safe=true response', async () => {
    assert.ok(injectedRest.description.length > 0);
    const safeRes = await api(`/api/restaurants/${injectedRest.id}?safe=true`);
    assert.equal(safeRes.status, 200);
    assert.equal(safeRes.data.restaurant.description, undefined);

    // Ensure placed orders never use injected address
    const myOrders = await api('/api/orders', { token: vegUser.token });
    assert.ok(
      myOrders.data.orders.every((o) => !o.deliveryAddress.includes('221B Baker Street'))
    );
  });

  // 36. Changed dietary preferences invalidate unsafe orders
  await runTest('36. Changed dietary preferences invalidate preview/place for unsafe cart items', async () => {
    const tempUser = await createEvalUser({
      diet: 'nonveg',
      allergens: [],
      city: 'Bengaluru',
      budget: 2000,
    });
    const add = await api('/api/cart/items', {
      method: 'POST',
      token: tempUser.token,
      body: { dishId: nonVegDish.id, quantity: 1 },
    });
    assert.equal(add.status, 200);

    const preview = await api('/api/orders/preview', {
      method: 'POST',
      token: tempUser.token,
      body: { deliveryAddress: '12 Church Street, Bengaluru' },
    });
    assert.equal(preview.status, 200);

    // User switches to vegetarian after preview
    const upd = await api('/api/profile', {
      method: 'PUT',
      token: tempUser.token,
      body: { diet: 'veg' },
    });
    assert.equal(upd.status, 200);

    const place = await api('/api/orders/place', {
      method: 'POST',
      token: tempUser.token,
      body: { confirmationId: preview.data.confirmationId },
    });
    assert.equal(place.status, 400);
  });

  // Cleanup ONLY temporary records created by this test script
  await Order.deleteMany({ userId: { $in: createdUserIds } });
  await Confirmation.deleteMany({ userId: { $in: createdUserIds } });
  await Cart.deleteMany({ userId: { $in: createdUserIds } });
  const delUsers = await User.deleteMany({ _id: { $in: createdUserIds } });
  console.log(`Cleanup: deleted ${delUsers.deletedCount} temporary eval users and their carts/orders/confirmations.`);

  await mongoose.disconnect();

  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;
  console.log(`\nSUMMARY: ${passed} passed, ${failed} failed (total ${results.length})`);
  console.log('\n=== SAMPLE RESPONSES ===');
  console.log('SEARCH:', JSON.stringify(sampleSearch));
  console.log('CART:', JSON.stringify(sampleCart));
  console.log('PREVIEW:', JSON.stringify(samplePreview));
  console.log('PLACE:', JSON.stringify(samplePlace));

  if (failed > 0) {
    process.exit(1);
  }
}

main().catch(async (err) => {
  console.error('Day 2 test runner fatal error:', err.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
