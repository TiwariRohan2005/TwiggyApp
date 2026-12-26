import mongoose from 'mongoose';

const dishSchema = new mongoose.Schema({
  id: {
    type: String,
    required: true,
    unique: true,
    index: true,
  },
  restaurant_id: {
    type: String,
    required: true,
    index: true,
  },
  name: {
    type: String,
    required: true,
    index: true,
  },
  veg_type: {
    type: String,
    enum: ['veg', 'egg', 'nonveg'],
    required: true,
    index: true,
  },
  jain_friendly: {
    type: Boolean,
    default: false,
    index: true,
  },
  spice_level: {
    type: Number,
    required: true,
    min: 0, // Dataset includes spice_level 0 on 430 dishes
    max: 5,
  },
  allergens: {
    type: [String],
    default: [],
    index: true,
  },
  price: {
    type: Number,
    required: true,
    min: 0,
    index: true,
  },
  prep_minutes: {
    type: Number,
    required: true,
    min: 0,
  },
  rating: {
    type: Number,
    min: 0,
    max: 5,
  },
});

const Dish = mongoose.model('Dish', dishSchema);
export default Dish;
