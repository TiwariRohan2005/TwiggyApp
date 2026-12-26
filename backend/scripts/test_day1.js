import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import Restaurant from '../models/Restaurant.js';
import Dish from '../models/Dish.js';
import User from '../models/User.js';
import { ensureSrvDns } from '../config/db.js';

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

async function api(urlPath, options = {}) {
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function main() {
  const mongoUri = process.env.MONGODB_URI?.trim();
  ensureSrvDns(mongoUri);
  await mongoose.connect(mongoUri, { dbName: 'twiggy_genie' });

  const uniqueSuffix = crypto.randomUUID().slice(0, 8);
  const testEmail = `test-${uniqueSuffix}@twiggy-genie.local`;
  const testPassword = `TestPass!${uniqueSuffix}`;
  let userToken = '';
  let evalToken1 = '';
  let evalToken2 = '';
  let evalUser1Id = '';
  let evalUser2Id = '';

  // 1. Backend health endpoint
  await runTest('1. Backend health endpoint returns 200 ok', async () => {
    const { status, data } = await api('/api/health');
    assert.equal(status, 200);
    assert.equal(data.status, 'ok');
  });

  // 2. MongoDB connection
  await runTest('2. MongoDB connection reports connected in health endpoint', async () => {
    const { status, data } = await api('/api/health');
    assert.equal(status, 200);
    assert.equal(data.database, 'connected');
  });

  // 3. Restaurant and dish counts
  await runTest('3. Database contains 120 restaurants and 3000 dishes', async () => {
    const rCount = await Restaurant.countDocuments();
    const dCount = await Dish.countDocuments();
    assert.equal(rCount, 120);
    assert.equal(dCount, 3000);
  });

  // 4. Seed idempotency check (no duplicate IDs, exact counts)
  await runTest('4. Seeded restaurants and dishes have no duplicate dataset IDs', async () => {
    const uniqueR = await Restaurant.distinct('id');
    const uniqueD = await Dish.distinct('id');
    assert.equal(uniqueR.length, 120);
    assert.equal(uniqueD.length, 3000);
  });

  // 5. User registration
  await runTest('5. User registration succeeds and hides passwordHash', async () => {
    const { status, data } = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Day1 Test User',
        email: testEmail,
        password: testPassword,
        city: 'Bengaluru',
        diet: 'veg',
        allergens: ['peanut'],
        budget: 450,
      }),
    });
    assert.equal(status, 201);
    assert.ok(data.token);
    assert.equal(data.user.email, testEmail.toLowerCase());
    assert.equal(data.user.passwordHash, undefined);
    userToken = data.token;
    createdUserIds.push(data.user.id);
  });

  // 6. Duplicate email rejection
  await runTest('6. Duplicate email registration is rejected with 409', async () => {
    const { status } = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Duplicate User',
        email: testEmail,
        password: testPassword,
        city: 'Mumbai',
      }),
    });
    assert.equal(status, 409);
  });

  // 7. Valid login
  await runTest('7. Valid login succeeds and returns JWT', async () => {
    const { status, data } = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: testEmail, password: testPassword }),
    });
    assert.equal(status, 200);
    assert.ok(data.token);
    assert.equal(data.user.passwordHash, undefined);
    userToken = data.token;
  });

  // 8. Incorrect password rejection
  await runTest('8. Incorrect password login is rejected with 401', async () => {
    const { status } = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: testEmail, password: 'WrongPassword123' }),
    });
    assert.equal(status, 401);
  });

  // 9. Authenticated profile retrieval
  await runTest('9. Authenticated GET /api/profile and /api/auth/me succeed', async () => {
    const profileRes = await api('/api/profile', {
      headers: { Authorization: `Bearer ${userToken}` },
    });
    assert.equal(profileRes.status, 200);
    assert.equal(profileRes.data.profile.city, 'Bengaluru');
    assert.equal(profileRes.data.profile.passwordHash, undefined);

    const meRes = await api('/api/auth/me', {
      headers: { Authorization: `Bearer ${userToken}` },
    });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.data.user.email, testEmail.toLowerCase());
  });

  // 10. Unauthorized profile rejection
  await runTest('10. Unauthorized GET /api/profile is rejected with 401', async () => {
    const noToken = await api('/api/profile');
    assert.equal(noToken.status, 401);

    const badToken = await api('/api/profile', {
      headers: { Authorization: 'Bearer invalid.jwt.token' },
    });
    assert.equal(badToken.status, 401);
  });

  // 11. Profile updates
  await runTest('11. PUT /api/profile updates address, city, diet, allergens, budget', async () => {
    const { status, data } = await api('/api/profile', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${userToken}` },
      body: JSON.stringify({
        address: '42 MG Road',
        city: 'Pune',
        diet: 'jain',
        allergens: ['dairy', 'soy'],
        budget: 650,
      }),
    });
    assert.equal(status, 200);
    assert.equal(data.profile.address, '42 MG Road');
    assert.equal(data.profile.city, 'Pune');
    assert.equal(data.profile.diet, 'jain');
    assert.deepEqual(data.profile.allergens.sort(), ['dairy', 'soy']);
    assert.equal(data.profile.budget, 650);
  });

  // 12. Invalid diet rejection
  await runTest('12. Invalid diet update is rejected with 400', async () => {
    const { status } = await api('/api/profile', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${userToken}` },
      body: JSON.stringify({ diet: 'keto' }),
    });
    assert.equal(status, 400);
  });

  // 13. Evaluation token creation
  await runTest('13. POST /api/eval/token creates fresh eval users and returns JWT', async () => {
    const res1 = await api('/api/eval/token', {
      method: 'POST',
      body: JSON.stringify({
        diet: 'veg',
        allergens: ['peanut'],
        city: 'Mumbai',
        budget: 500,
      }),
    });
    assert.equal(res1.status, 201);
    assert.ok(res1.data.token);
    evalToken1 = res1.data.token;

    const res2 = await api('/api/eval/token', {
      method: 'POST',
      body: JSON.stringify({
        diet: 'nonveg',
        allergens: ['shellfish'],
        city: 'Chennai',
        budget: 800,
      }),
    });
    assert.equal(res2.status, 201);
    assert.ok(res2.data.token);
    evalToken2 = res2.data.token;

    const badEval = await api('/api/eval/token', {
      method: 'POST',
      body: JSON.stringify({ diet: 'invalid', city: 'Mumbai' }),
    });
    assert.equal(badEval.status, 400);
  });

  // 14. Evaluation token authentication
  await runTest('14. Evaluation token authenticates against GET /api/profile', async () => {
    const { status, data } = await api('/api/profile', {
      headers: { Authorization: `Bearer ${evalToken1}` },
    });
    assert.equal(status, 200);
    assert.equal(data.profile.isEvalUser, true);
    assert.equal(data.profile.diet, 'veg');
    assert.deepEqual(data.profile.allergens, ['peanut']);
    assert.equal(data.profile.city, 'Mumbai');
    assert.equal(data.profile.budget, 500);
    evalUser1Id = data.profile.id;
    createdUserIds.push(evalUser1Id);
  });

  // 15. Isolation between two evaluation users
  await runTest('15. Two evaluation users have completely isolated identities and profiles', async () => {
    const { status, data } = await api('/api/profile', {
      headers: { Authorization: `Bearer ${evalToken2}` },
    });
    assert.equal(status, 200);
    assert.equal(data.profile.isEvalUser, true);
    assert.equal(data.profile.diet, 'nonveg');
    assert.deepEqual(data.profile.allergens, ['shellfish']);
    assert.equal(data.profile.city, 'Chennai');
    assert.equal(data.profile.budget, 800);
    evalUser2Id = data.profile.id;
    createdUserIds.push(evalUser2Id);

    assert.notEqual(evalUser1Id, evalUser2Id);
  });

  // Cleanup only records created by this test script
  if (createdUserIds.length > 0) {
    const delResult = await User.deleteMany({ _id: { $in: createdUserIds } });
    console.log(`Cleanup: deleted ${delResult.deletedCount} temporary test users.`);
  }

  await mongoose.disconnect();

  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;
  console.log(`\nSUMMARY: ${passed} passed, ${failed} failed (total ${results.length})`);

  if (failed > 0) {
    process.exit(1);
  }
}

main().catch(async (err) => {
  console.error('Test runner fatal error:', err.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
