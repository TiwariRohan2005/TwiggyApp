import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import Restaurant from '../models/Restaurant.js';
import Dish from '../models/Dish.js';
import { ensureSrvDns } from '../config/db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const DATASET_DIR = path.resolve(__dirname, '../../dataset/twiggy_genie_v1');

async function seed() {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) {
    console.error('MONGODB_URI is not set in backend/.env');
    process.exit(1);
  }

  const restaurantsPath = path.join(DATASET_DIR, 'restaurants.json');
  const dishesPath = path.join(DATASET_DIR, 'dishes.json');

  const restaurants = JSON.parse(fs.readFileSync(restaurantsPath, 'utf8'));
  const dishes = JSON.parse(fs.readFileSync(dishesPath, 'utf8'));

  if (restaurants.length !== 120) {
    throw new Error(`Expected 120 restaurants, found ${restaurants.length}`);
  }
  if (dishes.length !== 3000) {
    throw new Error(`Expected 3000 dishes, found ${dishes.length}`);
  }

  // Verify dish-to-restaurant relationships before writing
  const restaurantIds = new Set(restaurants.map((r) => r.id));
  const orphanDishes = dishes.filter((d) => !restaurantIds.has(d.restaurant_id));
  if (orphanDishes.length > 0) {
    throw new Error(`Found ${orphanDishes.length} orphan dishes without a valid restaurant_id`);
  }

  ensureSrvDns(uri);
  await mongoose.connect(uri, { dbName: 'twiggy_genie' });
  console.log(`Connected to MongoDB (db: ${mongoose.connection.name})`);

  // Idempotent upserts: preserve exact dataset IDs and untrusted descriptions
  const restaurantOps = restaurants.map((r) => ({
    updateOne: {
      filter: { id: r.id },
      update: {
        $set: {
          id: r.id,
          name: r.name,
          city: r.city,
          cuisine: r.cuisine,
          description: r.description,
          lat: r.lat,
          lng: r.lng,
          rating: r.rating,
          open_hours: r.open_hours,
          is_open: r.is_open,
          price_band: r.price_band,
        },
      },
      upsert: true,
    },
  }));

  const dishOps = dishes.map((d) => ({
    updateOne: {
      filter: { id: d.id },
      update: {
        $set: {
          id: d.id,
          restaurant_id: d.restaurant_id,
          name: d.name,
          veg_type: d.veg_type,
          jain_friendly: d.jain_friendly,
          spice_level: d.spice_level,
          allergens: d.allergens,
          price: d.price,
          prep_minutes: d.prep_minutes,
          rating: d.rating,
        },
      },
      upsert: true,
    },
  }));

  const rResult = await Restaurant.bulkWrite(restaurantOps);
  const dResult = await Dish.bulkWrite(dishOps);

  const totalRestaurants = await Restaurant.countDocuments();
  const totalDishes = await Dish.countDocuments();

  const cityCounts = await Restaurant.aggregate([
    { $group: { _id: '$city', count: { $sum: 1 } } },
    { $sort: { _id: 1 } },
  ]);

  console.log('Seed complete (users, carts, and orders untouched):');
  console.log(`  Restaurants upserted: ${rResult.upsertedCount}, matched: ${rResult.matchedCount}, total in DB: ${totalRestaurants}`);
  console.log(`  Dishes upserted: ${dResult.upsertedCount}, matched: ${dResult.matchedCount}, total in DB: ${totalDishes}`);
  console.log('  Orphan dishes: 0');
  console.log('  City-wise restaurant counts:');
  for (const row of cityCounts) {
    console.log(`    ${row._id}: ${row.count}`);
  }

  await mongoose.disconnect();
}

seed().catch(async (error) => {
  console.error('Seed failed:', error.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
