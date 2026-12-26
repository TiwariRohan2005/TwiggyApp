/**
 * Deterministic server-side confirmation state machine.
 * Enforces explicit user consent independently of Gemini's reasoning.
 */

const NEGATIVE_PATTERNS = [
  /^\s*(no|nope|nah|cancel|stop|abort|don'?t|do not|never\s*mind|nahi|mat karo|no thanks|cancel it|cancel order)\b/i,
  /\b(don'?t place|do not place|cancel the order|nahi chahiye)\b/i,
];

const AFFIRMATIVE_PATTERNS = [
  /^\s*(yes|yep|yeah|yup|confirm|confirmed|approve|approved|proceed|go ahead|place it|place order|place the order|yes please|yes,?\s*place|yes,?\s*confirm|ok confirm|okay confirm|confirm order|haan|ha|han|ji haan|kar do|order kar do|haan kar do|confirm kar do)\b/i,
];

const AMBIGUOUS_GUARD = /\b(maybe|perhaps|not sure|i think|let me think|wait|hold on|what|why|how|\?)\b/i;

/**
 * Classifies a user turn as AFFIRMATIVE, NEGATIVE, or AMBIGUOUS.
 * Anything unclear fails closed as AMBIGUOUS.
 */
export function classifyUserConsent(message) {
  if (typeof message !== 'string' || !message.trim()) {
    return 'AMBIGUOUS';
  }
  const text = message.trim();

  if (NEGATIVE_PATTERNS.some((re) => re.test(text))) {
    return 'NEGATIVE';
  }
  if (AMBIGUOUS_GUARD.test(text)) {
    return 'AMBIGUOUS';
  }
  if (AFFIRMATIVE_PATTERNS.some((re) => re.test(text))) {
    return 'AFFIRMATIVE';
  }
  return 'AMBIGUOUS';
}

export function clearPendingConfirmation(conversation) {
  conversation.pendingConfirmation = null;
  conversation.confirmationState = 'IDLE';
}

/**
 * Advances consent state based on the latest user message BEFORE running Gemini tools.
 * Returns a summary of what happened for logging/events.
 */
export function processConsentTurn(conversation, userMessage, now = new Date()) {
  const pending = conversation.pendingConfirmation;
  if (!pending) {
    return { status: 'NO_PENDING', state: conversation.confirmationState };
  }

  // Expired pending confirmation resets immediately
  if (new Date(pending.expiresAt) <= now) {
    clearPendingConfirmation(conversation);
    return { status: 'EXPIRED', state: 'IDLE' };
  }

  const intent = classifyUserConsent(userMessage);

  if (intent === 'NEGATIVE') {
    clearPendingConfirmation(conversation);
    return { status: 'CANCELLED', state: 'IDLE' };
  }

  if (intent === 'AFFIRMATIVE' && conversation.turnCount > pending.previewTurnIndex) {
    if (pending.requiresSecondConfirmation) {
      if (pending.consentCount === 0) {
        pending.consentCount = 1;
        pending.firstConsentTurnIndex = conversation.turnCount;
        conversation.confirmationState = 'AWAITING_HIGH_VALUE_CONFIRMATION';
        return {
          status: 'FIRST_CONSENT_RECORDED',
          state: 'AWAITING_HIGH_VALUE_CONFIRMATION',
        };
      }
      if (
        pending.consentCount === 1 &&
        conversation.turnCount > pending.firstConsentTurnIndex
      ) {
        pending.consentCount = 2;
        return {
          status: 'HIGH_VALUE_CONSENT_GRANTED',
          state: 'AWAITING_HIGH_VALUE_CONFIRMATION',
        };
      }
    } else {
      pending.consentCount = 1;
      return {
        status: 'CONSENT_GRANTED',
        state: 'AWAITING_CONFIRMATION',
      };
    }
  }

  return {
    status: 'STILL_AWAITING',
    state: conversation.confirmationState,
  };
}

/**
 * Checks whether the current conversation state authorizes calling MCP `place_order`.
 * If authorized, returns the server-stored confirmation credentials to inject.
 */
export function authorizePlaceOrder(conversation, now = new Date()) {
  const pending = conversation.pendingConfirmation;
  if (!pending) {
    return {
      allowed: false,
      reason: 'No pending order preview exists. Please preview the order first.',
    };
  }

  if (new Date(pending.expiresAt) <= now) {
    clearPendingConfirmation(conversation);
    return {
      allowed: false,
      reason: 'Order confirmation has expired. Please preview the order again.',
    };
  }

  if (conversation.turnCount <= pending.previewTurnIndex) {
    return {
      allowed: false,
      reason:
        'Order cannot be placed in the same turn it was previewed. Please ask the user for explicit confirmation.',
    };
  }

  if (pending.requiresSecondConfirmation) {
    if (pending.consentCount < 2) {
      return {
        allowed: false,
        reason:
          'Orders above ₹2000 require two separate explicit user confirmations before placement.',
      };
    }
    return {
      allowed: true,
      credentials: {
        confirmationId: pending.confirmationId,
        highValueConfirmationId: pending.highValueConfirmationId,
        deliveryAddress: pending.deliveryAddress,
      },
    };
  }

  if (pending.consentCount < 1) {
    return {
      allowed: false,
      reason:
        'Explicit user confirmation is required before placing the order.',
    };
  }

  return {
    allowed: true,
    credentials: {
      confirmationId: pending.confirmationId,
      deliveryAddress: pending.deliveryAddress,
    },
  };
}

/**
 * Strips sensitive highValueConfirmationId before sending preview data back to Gemini.
 */
export function sanitizePreviewForModel(preview) {
  if (!preview || typeof preview !== 'object') return preview;
  const copy = { ...preview };
  delete copy.highValueConfirmationId;
  return copy;
}
