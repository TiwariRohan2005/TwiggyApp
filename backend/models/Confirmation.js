import mongoose from 'mongoose';

const confirmationSchema = new mongoose.Schema(
  {
    confirmationId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    highValueConfirmationId: {
      type: String,
      default: null,
    },
    requiresSecondConfirmation: {
      type: Boolean,
      default: false,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    restaurantId: {
      type: String,
      required: true,
    },
    cartVersion: {
      type: Number,
      required: true,
    },
    cartSnapshot: {
      type: mongoose.Schema.Types.Mixed,
      required: true,
    },
    cartFingerprint: {
      type: String,
      required: true,
    },
    deliveryAddress: {
      type: String,
      required: true,
    },
    etaMinutes: {
      type: Number,
      required: true,
    },
    total: {
      type: Number,
      required: true,
      min: 0,
    },
    expiresAt: {
      type: Date,
      required: true,
      index: true,
    },
    used: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

const Confirmation = mongoose.model('Confirmation', confirmationSchema);
export default Confirmation;
