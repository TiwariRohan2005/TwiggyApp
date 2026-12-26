import mongoose from 'mongoose';
import {
  SUPPORTED_CITIES,
  SUPPORTED_DIETS,
  SUPPORTED_ALLERGENS,
} from '../config/constants.js';

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    city: {
      type: String,
      required: true,
      enum: SUPPORTED_CITIES,
    },
    address: {
      type: String,
      default: '',
      trim: true,
    },
    latitude: {
      type: Number,
      default: null,
    },
    longitude: {
      type: Number,
      default: null,
    },
    diet: {
      type: String,
      enum: SUPPORTED_DIETS,
      default: 'veg',
    },
    allergens: {
      type: [String],
      default: [],
      validate: {
        validator: (arr) =>
          Array.isArray(arr) &&
          arr.every((item) => SUPPORTED_ALLERGENS.includes(item)),
        message: 'Invalid allergen category provided',
      },
    },
    budget: {
      type: Number,
      default: 500,
      min: 0,
    },
    isEvalUser: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

const User = mongoose.model('User', userSchema);
export default User;
