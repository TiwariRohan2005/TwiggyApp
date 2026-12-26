import mongoose from 'mongoose';

const messageSchema = new mongoose.Schema(
  {
    role: {
      type: String,
      enum: ['user', 'assistant'],
      required: true,
    },
    text: {
      type: String,
      default: '',
    },
    toolCalls: {
      type: [mongoose.Schema.Types.Mixed],
      default: [],
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const pendingConfirmationSchema = new mongoose.Schema(
  {
    confirmationId: { type: String, required: true },
    highValueConfirmationId: { type: String, default: null },
    requiresSecondConfirmation: { type: Boolean, default: false },
    total: { type: Number, required: true },
    restaurantId: { type: String, default: null },
    restaurantName: { type: String, default: null },
    cartVersion: { type: Number, default: null },
    deliveryAddress: { type: String, default: '' },
    expiresAt: { type: Date, required: true },
    previewTurnIndex: { type: Number, required: true },
    firstConsentTurnIndex: { type: Number, default: null },
    consentCount: { type: Number, default: 0 },
  },
  { _id: false }
);

const conversationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    conversationId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    messages: {
      type: [messageSchema],
      default: [],
    },
    confirmationState: {
      type: String,
      enum: [
        'IDLE',
        'AWAITING_CONFIRMATION',
        'AWAITING_HIGH_VALUE_CONFIRMATION',
        'ORDER_PLACED',
      ],
      default: 'IDLE',
    },
    pendingConfirmation: {
      type: pendingConfirmationSchema,
      default: null,
    },
    turnCount: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true }
);

const Conversation = mongoose.model('Conversation', conversationSchema);
export default Conversation;
