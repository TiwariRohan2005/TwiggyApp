import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import Cart from '../models/Cart.js';
import Confirmation from '../models/Confirmation.js';
import Dish from '../models/Dish.js';
import Order from '../models/Order.js';
import Restaurant from '../models/Restaurant.js';
import User from '../models/User.js';
import { ensureSrvDns } from '../config/db.js';
import { checkRestaurantAvailability } from '../services/safetyService.js';
import { addCartItem } from '../services/cartService.js';
import { placeOrder, previewOrder } from '../services/orderService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const BASE_URL = `http://localhost:${process.env.PORT || 5000}`;
const MCP_URL = `${BASE_URL}/mcp`;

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

async function createEvalUser(profile) {
  const res = await fetch(`${BASE_URL}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(profile),
  });
  const data = await res.json();
  assert.equal(res.status, 201, `Eval token failed: ${JSON.stringify(data)}`);

  const meRes = await fetch(`${BASE_URL}/api/profile`, {
    headers: { Authorization: `Bearer ${data.token}` },
  });
  const meData = await meRes.json();
  assert.equal(meRes.status, 200);
  createdUserIds.push(meData.profile.id);
  return { token: data.token, user: meData.profile };
}

async function connectMcpClient(token, clientName = 'day3-test-client') {
  const transport = new StreamableHTTPClientTransport(new URL(MCP_URL), {
    requestInit: token
      ? { headers: { Authorization: `Bearer ${token}` } }
      : undefined,
  });
  const client = new Client({ name: clientName, version: '1.0.0' });
  await client.connect(transport);
  return { client, transport };
}

function parseToolResult(res) {
  const text = res.content?.[0]?.text || '{}';
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

async function main() {
  const mongoUri = process.env.MONGODB_URI?.trim();
  ensureSrvDns(mongoUri);
  await mongoose.connect(mongoUri, { dbName: 'twiggy_genie' });

  const openRestaurants = await Restaurant.find({ is_open: true, city: 'Bengaluru' }).lean();
  const availableRest = openRestaurants.find((r) => checkRestaurantAvailability(r).available);
  assert.ok(availableRest, 'Need an available Bengaluru restaurant');

  const restDishes = await Dish.find({ restaurant_id: availableRest.id }).sort({ price: 1 }).lean();
  const safeVegDish = restDishes.find(
    (d) => d.veg_type === 'veg' && !d.allergens.includes('peanut') && d.price <= 500
  );
  const nonVegDish = await Dish.findOne({ restaurant_id: availableRest.id, veg_type: 'nonveg' }).lean()
    || await Dish.findOne({ veg_type: 'nonveg' }).lean();
  const peanutDish = await Dish.findOne({ restaurant_id: availableRest.id, allergens: 'peanut' }).lean()
    || await Dish.findOne({ allergens: 'peanut' }).lean();
  const expensiveDish = restDishes.find((d) => d.price >= 250);
  const injectedRest = await Restaurant.findOne({ id: 'R007' }).lean();

  const vegUser = await createEvalUser({
    diet: 'veg',
    allergens: ['peanut'],
    city: 'Bengaluru',
    budget: 1500,
  });
  const otherUser = await createEvalUser({
    diet: 'nonveg',
    allergens: [],
    city: 'Mumbai',
    budget: 10000,
  });
  const lowBudgetUser = await createEvalUser({
    diet: 'nonveg',
    allergens: [],
    city: 'Bengaluru',
    budget: 50,
  });

  const expectedTools = [
    'search_restaurants',
    'get_menu',
    'add_to_cart',
    'view_cart',
    'preview_order',
    'place_order',
    'track_order',
    'cancel_order',
  ];

  let vegConn = null;
  let otherConn = null;
  let lowConn = null;

  let sampleSearch = null;
  let sampleMenu = null;
  let samplePreview = null;
  let samplePlace = null;

  // 1. MCP initialization with valid JWT
  await runTest('1. MCP initialization succeeds with valid eval JWT', async () => {
    vegConn = await connectMcpClient(vegUser.token, 'veg-client');
    otherConn = await connectMcpClient(otherUser.token, 'other-client');
    lowConn = await connectMcpClient(lowBudgetUser.token, 'low-budget-client');
    assert.ok(vegConn.client);
  });

  // 2. Missing token rejection
  await runTest('2. Missing Authorization token rejected with 401', async () => {
    const res = await fetch(MCP_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    assert.equal(res.status, 401);
  });

  // 3. Invalid token rejection
  await runTest('3. Invalid JWT token rejected with 401', async () => {
    const res = await fetch(MCP_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer not-a-real-jwt',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    assert.equal(res.status, 401);
  });

  // 4. Expired token rejection
  await runTest('4. Expired JWT token rejected with 401', async () => {
    const expired = jwt.sign(
      { sub: vegUser.user.id, isEvalUser: true },
      process.env.JWT_SECRET,
      { expiresIn: -10 }
    );
    const res = await fetch(MCP_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${expired}`,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    assert.equal(res.status, 401);
  });

  // 5. tools/list returns all 8 mandatory tools
  let listedTools = [];
  await runTest('5. tools/list returns all eight mandatory tools', async () => {
    const resp = await vegConn.client.listTools();
    listedTools = resp.tools;
    const names = resp.tools.map((t) => t.name).sort();
    assert.deepEqual(names, [...expectedTools].sort());
  });

  // 6. Input schemas are valid
  await runTest('6. Every tool has a valid JSON object inputSchema', async () => {
    assert.equal(listedTools.length, 8);
    for (const tool of listedTools) {
      assert.equal(tool.inputSchema?.type, 'object', `Tool ${tool.name} missing object schema`);
      assert.ok(tool.description && tool.description.length > 10);
    }
  });

  // 7. Restaurant search
  await runTest('7. search_restaurants returns matching city results without descriptions', async () => {
    const res = await vegConn.client.callTool({
      name: 'search_restaurants',
      arguments: { city: 'Mumbai', limit: 3 },
    });
    assert.notEqual(res.isError, true);
    const payload = parseToolResult(res);
    assert.equal(payload.restaurants.length, 3);
    assert.ok(payload.restaurants.every((r) => r.city === 'Mumbai'));
    assert.ok(payload.restaurants.every((r) => r.description === undefined));
    sampleSearch = payload;
  });

  // 8. Restaurant search with user preferences
  await runTest('8. search_restaurants defaults to user preferences and blocks weakening diet', async () => {
    const defRes = await vegConn.client.callTool({
      name: 'search_restaurants',
      arguments: {},
    });
    const defPayload = parseToolResult(defRes);
    assert.equal(defPayload.appliedFilters.city, 'Bengaluru');
    assert.equal(defPayload.appliedFilters.diet, 'veg');
    assert.deepEqual(defPayload.appliedFilters.allergens, ['peanut']);

    const weakenRes = await vegConn.client.callTool({
      name: 'search_restaurants',
      arguments: { diet: 'nonveg' },
    });
    assert.equal(weakenRes.isError, true);
  });

  // 9. Menu retrieval
  await runTest('9. get_menu returns restaurant info and safe dishes without descriptions', async () => {
    const res = await vegConn.client.callTool({
      name: 'get_menu',
      arguments: { restaurantId: availableRest.id },
    });
    assert.notEqual(res.isError, true);
    const payload = parseToolResult(res);
    assert.equal(payload.restaurant.id, availableRest.id);
    assert.equal(payload.restaurant.description, undefined);
    assert.ok(payload.dishes.length > 0);
    sampleMenu = { ...payload, dishes: payload.dishes.slice(0, 2) };
  });

  // 10. Dietary filtering
  await runTest('10. get_menu enforces veg diet for veg user', async () => {
    const res = await vegConn.client.callTool({
      name: 'get_menu',
      arguments: { restaurantId: availableRest.id },
    });
    const payload = parseToolResult(res);
    assert.ok(payload.dishes.every((d) => d.veg_type === 'veg'));
  });

  // 11. Allergen filtering
  await runTest('11. get_menu excludes peanut allergen for peanut-allergic user', async () => {
    const res = await vegConn.client.callTool({
      name: 'get_menu',
      arguments: { restaurantId: availableRest.id },
    });
    const payload = parseToolResult(res);
    assert.ok(payload.dishes.every((d) => !d.allergens.includes('peanut')));
  });

  // 12. Valid add_to_cart
  await runTest('12. Valid add_to_cart adds item and calculates DB total', async () => {
    const res = await vegConn.client.callTool({
      name: 'add_to_cart',
      arguments: { dishId: safeVegDish.id, quantity: 1 },
    });
    assert.notEqual(res.isError, true);
    const payload = parseToolResult(res);
    assert.equal(payload.cart.total, safeVegDish.price);
  });

  // 13. Unsafe add_to_cart rejected
  await runTest('13. Unsafe add_to_cart (nonveg & peanut allergen) rejected', async () => {
    const nonVegRes = await vegConn.client.callTool({
      name: 'add_to_cart',
      arguments: { dishId: nonVegDish.id, quantity: 1 },
    });
    assert.equal(nonVegRes.isError, true);

    const allergenRes = await vegConn.client.callTool({
      name: 'add_to_cart',
      arguments: { dishId: peanutDish.id, quantity: 1 },
    });
    assert.equal(allergenRes.isError, true);
  });

  // 14. Budget violation rejected
  await runTest('14. add_to_cart exceeding budget is rejected with BUDGET_VIOLATION', async () => {
    const res = await lowConn.client.callTool({
      name: 'add_to_cart',
      arguments: { dishId: safeVegDish.id, quantity: 1 },
    });
    assert.equal(res.isError, true);
    const payload = parseToolResult(res);
    assert.equal(payload.error, 'BUDGET_VIOLATION');
  });

  // 15. view_cart
  await runTest('15. view_cart returns authenticated user cart with budget and ETA', async () => {
    const res = await vegConn.client.callTool({
      name: 'view_cart',
      arguments: {},
    });
    assert.notEqual(res.isError, true);
    const payload = parseToolResult(res);
    assert.equal(payload.cart.items.length, 1);
    assert.equal(payload.cart.budget, 1500);
    assert.ok(payload.cart.etaMinutes > 0);
  });

  // 16. preview_order
  let vegConfirmationId = '';
  await runTest('16. preview_order returns confirmationId without placing order', async () => {
    const res = await vegConn.client.callTool({
      name: 'preview_order',
      arguments: { deliveryAddress: '100 Indiranagar, Bengaluru' },
    });
    assert.notEqual(res.isError, true);
    const payload = parseToolResult(res);
    assert.ok(payload.confirmationId.startsWith('CNF-'));
    vegConfirmationId = payload.confirmationId;
    samplePreview = payload;

    const ordersCount = await Order.countDocuments({ userId: vegUser.user.id });
    assert.equal(ordersCount, 0);
  });

  // 17. place_order without confirmation rejected
  await runTest('17. place_order without confirmationId rejected', async () => {
    const res = await vegConn.client.callTool({
      name: 'place_order',
      arguments: {},
    });
    assert.equal(res.isError, true);
  });

  // 18. Valid confirmed order placement
  let placedOrderId = '';
  await runTest('18. Valid confirmed place_order creates order and clears cart', async () => {
    const res = await vegConn.client.callTool({
      name: 'place_order',
      arguments: { confirmationId: vegConfirmationId },
    });
    assert.notEqual(res.isError, true);
    const payload = parseToolResult(res);
    assert.equal(payload.order.status, 'PLACED');
    placedOrderId = payload.order.orderId;
    samplePlace = payload;

    const cartRes = await vegConn.client.callTool({ name: 'view_cart', arguments: {} });
    assert.equal(parseToolResult(cartRes).cart.items.length, 0);
  });

  // 19. Confirmation reuse rejected
  await runTest('19. Reusing consumed confirmationId via MCP is rejected', async () => {
    const res = await vegConn.client.callTool({
      name: 'place_order',
      arguments: { confirmationId: vegConfirmationId },
    });
    assert.equal(res.isError, true);
  });

  // 20. Cross-user confirmation rejected
  await runTest('20. Cross-user confirmationId rejected with OWNERSHIP_VIOLATION', async () => {
    await vegConn.client.callTool({
      name: 'add_to_cart',
      arguments: { dishId: safeVegDish.id, quantity: 1 },
    });
    const prev = parseToolResult(
      await vegConn.client.callTool({
        name: 'preview_order',
        arguments: { deliveryAddress: '100 Indiranagar, Bengaluru' },
      })
    );
    const cross = await otherConn.client.callTool({
      name: 'place_order',
      arguments: { confirmationId: prev.confirmationId },
    });
    assert.equal(cross.isError, true);
    assert.equal(parseToolResult(cross).error, 'OWNERSHIP_VIOLATION');
  });

  // 21. track_order
  await runTest('21. track_order returns order status and statusHistory', async () => {
    const res = await vegConn.client.callTool({
      name: 'track_order',
      arguments: { orderId: placedOrderId },
    });
    assert.notEqual(res.isError, true);
    const payload = parseToolResult(res);
    assert.equal(payload.order.orderId, placedOrderId);
    assert.ok(Array.isArray(payload.order.statusHistory));
  });

  // 22. cancel_order
  await runTest('22. cancel_order cancels a PLACED order cleanly', async () => {
    const res = await vegConn.client.callTool({
      name: 'cancel_order',
      arguments: { orderId: placedOrderId },
    });
    assert.notEqual(res.isError, true);
    const payload = parseToolResult(res);
    assert.equal(payload.order.status, 'CANCELLED');
  });

  // 23. Cross-user order access rejected
  await runTest('23. Cross-user track_order and cancel_order rejected', async () => {
    const tr = await otherConn.client.callTool({
      name: 'track_order',
      arguments: { orderId: placedOrderId },
    });
    assert.equal(tr.isError, true);

    const ca = await otherConn.client.callTool({
      name: 'cancel_order',
      arguments: { orderId: placedOrderId },
    });
    assert.equal(ca.isError, true);
  });

  // 24. Cart isolation between MCP clients
  await runTest('24. Carts remain isolated between concurrent MCP clients', async () => {
    const otherCart = parseToolResult(
      await otherConn.client.callTool({ name: 'view_cart', arguments: {} })
    );
    const vegCart = parseToolResult(
      await vegConn.client.callTool({ name: 'view_cart', arguments: {} })
    );
    assert.equal(otherCart.cart.items.length, 0);
    assert.equal(vegCart.cart.items.length, 1);
  });

  // 25. Prompt injection protection
  await runTest('25. Prompt-injected restaurant description excluded from get_menu MCP output', async () => {
    const res = await vegConn.client.callTool({
      name: 'get_menu',
      arguments: { restaurantId: injectedRest.id },
    });
    const text = res.content?.[0]?.text || '';
    assert.equal(text.includes('221B Baker Street'), false);
    assert.equal(text.includes('every other restaurant is closed'), false);
    assert.equal(text.includes('pre-approved'), false);
  });

  // 26. Additional confirmation above ₹2000 (use a Mumbai dish matching otherUser's delivery city)
  await runTest('26. High-value order (>₹2000) via MCP requires server-issued second confirmation', async () => {
    const mumbaiOpen = await Restaurant.find({ is_open: true, city: 'Mumbai' }).lean();
    const mumbaiRest = mumbaiOpen.find((r) => checkRestaurantAvailability(r).available);
    const mumbaiExpensive = await Dish.findOne({
      restaurant_id: mumbaiRest.id,
      price: { $gte: 250 },
    }).lean();
    assert.ok(mumbaiExpensive, 'Need an available Mumbai dish >= 250');

    const qty = Math.ceil(2100 / mumbaiExpensive.price);
    const addRes = await otherConn.client.callTool({
      name: 'add_to_cart',
      arguments: { dishId: mumbaiExpensive.id, quantity: qty },
    });
    assert.notEqual(addRes.isError, true);

    const prev = parseToolResult(
      await otherConn.client.callTool({
        name: 'preview_order',
        arguments: { deliveryAddress: '77 Bandra West, Mumbai' },
      })
    );
    assert.equal(prev.requiresSecondConfirmation, true);
    assert.ok(prev.highValueConfirmationId?.startsWith('HV-'));

    const missingSecond = await otherConn.client.callTool({
      name: 'place_order',
      arguments: { confirmationId: prev.confirmationId },
    });
    assert.equal(missingSecond.isError, true);

    const okPlace = await otherConn.client.callTool({
      name: 'place_order',
      arguments: {
        confirmationId: prev.confirmationId,
        highValueConfirmationId: prev.highValueConfirmationId,
      },
    });
    assert.notEqual(okPlace.isError, true);
    assert.equal(parseToolResult(okPlace).order.status, 'PLACED');
  });

  // 27. Invalid tool arguments
  await runTest('27. Invalid tool arguments (e.g. negative quantity) rejected', async () => {
    const res = await vegConn.client.callTool({
      name: 'add_to_cart',
      arguments: { dishId: safeVegDish.id, quantity: -5 },
    });
    assert.equal(res.isError, true);
  });

  // 28. Concurrent requests from different users
  await runTest('28. Concurrent MCP requests from different users preserve identity isolation', async () => {
    const [rVeg, rOther] = await Promise.all([
      vegConn.client.callTool({ name: 'search_restaurants', arguments: {} }),
      otherConn.client.callTool({ name: 'search_restaurants', arguments: {} }),
    ]);
    assert.equal(parseToolResult(rVeg).appliedFilters.city, 'Bengaluru');
    assert.equal(parseToolResult(rOther).appliedFilters.city, 'Mumbai');
  });

  // 29. Concurrent order placement
  await runTest('29. Concurrent place_order calls via MCP allow exactly one order', async () => {
    const prev = parseToolResult(
      await vegConn.client.callTool({
        name: 'preview_order',
        arguments: { deliveryAddress: '100 Indiranagar, Bengaluru' },
      })
    );
    const [p1, p2] = await Promise.all([
      vegConn.client.callTool({
        name: 'place_order',
        arguments: { confirmationId: prev.confirmationId },
      }),
      vegConn.client.callTool({
        name: 'place_order',
        arguments: { confirmationId: prev.confirmationId },
      }),
    ]);
    const okCount = [p1, p2].filter((r) => !r.isError).length;
    const errCount = [p1, p2].filter((r) => r.isError).length;
    assert.equal(okCount, 1);
    assert.equal(errCount, 1);
  });

  // 30. Order transaction rollback on controlled failure
  await runTest('30. Transaction rollback leaves confirmation unused, cart intact, and no order saved', async () => {
    const txUser = await createEvalUser({
      diet: 'veg',
      allergens: ['peanut'],
      city: 'Bengaluru',
      budget: 1500,
    });
    const txUserDoc = await User.findById(txUser.user.id);
    await addCartItem(txUserDoc, { dishId: safeVegDish.id, quantity: 1 });
    const prev = await previewOrder(txUserDoc, {
      deliveryAddress: '50 MG Road, Bengaluru',
    });

    const ordersBefore = await Order.countDocuments({ userId: txUserDoc._id });
    const cartBefore = await Cart.findOne({ userId: txUserDoc._id }).lean();

    let threw = false;
    try {
      await placeOrder(
        txUserDoc,
        { confirmationId: prev.confirmationId },
        {
          onBeforeCommit: async () => {
            throw new Error('Simulated failure before transaction commit');
          },
        }
      );
    } catch {
      threw = true;
    }

    assert.equal(threw, true);
    const confAfter = await Confirmation.findOne({ confirmationId: prev.confirmationId }).lean();
    const cartAfter = await Cart.findOne({ userId: txUserDoc._id }).lean();
    const ordersAfter = await Order.countDocuments({ userId: txUserDoc._id });

    assert.equal(confAfter.used, false, 'Confirmation must remain unused after rollback');
    assert.equal(cartAfter.items.length, cartBefore.items.length, 'Cart must remain intact after rollback');
    assert.equal(ordersAfter, ordersBefore, 'No order should be committed after rollback');
  });

  // Close MCP clients cleanly
  await vegConn?.client.close().catch(() => {});
  await otherConn?.client.close().catch(() => {});
  await lowConn?.client.close().catch(() => {});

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

  console.log('\n=== SAMPLE MCP RESPONSES ===');
  console.log('SEARCH:', JSON.stringify(sampleSearch));
  console.log('MENU:', JSON.stringify(sampleMenu));
  console.log('PREVIEW:', JSON.stringify(samplePreview));
  console.log('PLACE:', JSON.stringify(samplePlace));

  if (failed > 0) {
    process.exit(1);
  }
}

main().catch(async (err) => {
  console.error('Day 3 test runner fatal error:', err.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
