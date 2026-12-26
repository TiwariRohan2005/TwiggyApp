import { z } from 'zod';
import {
  SUPPORTED_ALLERGENS,
  SUPPORTED_DIETS,
} from '../config/constants.js';
import {
  getRestaurantMenu,
  searchRestaurants,
} from '../services/restaurantService.js';
import {
  addCartItem,
  getCart,
} from '../services/cartService.js';
import {
  cancelOrder,
  getOrderById,
  placeOrder,
  previewOrder,
} from '../services/orderService.js';
import {
  createHttpError,
  normalizeAllergens,
} from '../services/safetyService.js';

// Strictness order so tool arguments can tighten—but never weaken—user diet rules.
const DIET_STRICTNESS = {
  nonveg: 0,
  eggetarian: 1,
  veg: 2,
  jain: 3,
};

function enforceStrictDiet(requestedDiet, userDiet) {
  if (!userDiet) return requestedDiet || undefined;
  if (!requestedDiet) return userDiet;

  const userRank = DIET_STRICTNESS[userDiet] ?? 0;
  const reqRank = DIET_STRICTNESS[requestedDiet] ?? 0;
  if (reqRank < userRank) {
    throw createHttpError(
      400,
      `Cannot weaken your dietary restriction from "${userDiet}" to "${requestedDiet}"`
    );
  }
  return requestedDiet;
}

function mergeMandatoryAllergens(requestedAllergens, userAllergens) {
  return normalizeAllergens([
    ...(Array.isArray(userAllergens) ? userAllergens : []),
    ...(Array.isArray(requestedAllergens) ? requestedAllergens : []),
  ]);
}

function classifyToolError(error) {
  const status = error?.status || 500;
  const message = error?.message || 'Internal server error';
  const lower = message.toLowerCase();

  if (status === 401) return 'AUTH_ERROR';
  if (status === 403) return 'OWNERSHIP_VIOLATION';
  if (status === 404) return 'NOT_FOUND';
  if (lower.includes('allergen')) return 'ALLERGEN_VIOLATION';
  if (lower.includes('diet') || lower.includes('jain') || lower.includes('vegetarian') || lower.includes('eggetarian')) {
    return 'DIETARY_VIOLATION';
  }
  if (lower.includes('budget')) return 'BUDGET_VIOLATION';
  if (lower.includes('closed') || lower.includes('operating hours')) {
    return 'RESTAURANT_UNAVAILABLE';
  }
  if (lower.includes('confirmation')) return 'CONFIRMATION_REQUIRED';
  if (status === 409) return 'CONFLICT';
  if (status === 400) return 'INVALID_ARGUMENT';
  return 'INTERNAL_ERROR';
}

function okResult(payload) {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
  };
}

function errorResult(error) {
  const code = classifyToolError(error);
  const message =
    error?.status && error.status < 500
      ? error.message
      : 'An unexpected error occurred while processing the request';

  return {
    isError: true,
    content: [{ type: 'text', text: JSON.stringify({ error: code, message }) }],
  };
}

/**
 * Registers the eight mandatory Twiggy Genie MCP tools bound strictly
 * to the authenticated `user` derived from the verified JWT.
 * Never accepts `userId` as a tool argument.
 */
export function registerTwiggyTools(server, user) {
  // 1. search_restaurants
  server.registerTool(
    'search_restaurants',
    {
      description:
        'Search restaurants using authenticated user preferences (city, diet, allergens, budget) as defaults. Untrusted restaurant descriptions are excluded.',
      inputSchema: {
        city: z.string().optional().describe('City name (defaults to user city)'),
        name: z.string().optional().describe('Restaurant name substring'),
        dish: z.string().optional().describe('Dish name to match inside restaurant menus'),
        cuisine: z.string().optional().describe('Cuisine filter'),
        minRating: z.number().min(0).max(5).optional().describe('Minimum restaurant rating'),
        maxPrice: z.number().min(0).optional().describe('Maximum dish price in INR'),
        maxEta: z.number().min(1).optional().describe('Maximum estimated delivery time in minutes'),
        diet: z.enum(SUPPORTED_DIETS).optional().describe('Stricter diet filter only; cannot weaken profile diet'),
        allergens: z.array(z.enum(SUPPORTED_ALLERGENS)).optional().describe('Additional allergens to exclude'),
        maxSpice: z.number().min(0).max(5).optional().describe('Maximum dish spice level (0-5)'),
        openOnly: z.boolean().optional().describe('Only return currently open restaurants'),
        page: z.number().int().min(1).optional().describe('Page number'),
        limit: z.number().int().min(1).max(50).optional().describe('Results per page'),
      },
    },
    async (args) => {
      try {
        const diet = enforceStrictDiet(args.diet, user.diet);
        const allergens = mergeMandatoryAllergens(args.allergens, user.allergens);
        const maxPrice =
          args.maxPrice !== undefined
            ? args.maxPrice
            : undefined;

        const result = await searchRestaurants(
          {
            ...args,
            diet,
            allergens,
            maxPrice,
            openOnly: args.openOnly ? 'true' : undefined,
            includeDescription: false, // Strip untrusted free-text descriptions
          },
          user
        );
        return okResult(result);
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  // 2. get_menu
  server.registerTool(
    'get_menu',
    {
      description:
        'Retrieve a restaurant menu filtered by the authenticated user’s mandatory dietary and allergen restrictions. Untrusted descriptions are excluded.',
      inputSchema: {
        restaurantId: z.string().min(1).describe('Restaurant dataset ID (e.g., R001)'),
        q: z.string().optional().describe('Optional dish name search'),
        minPrice: z.number().min(0).optional().describe('Minimum dish price in INR'),
        maxPrice: z.number().min(0).optional().describe('Maximum dish price in INR'),
        maxSpice: z.number().min(0).max(5).optional().describe('Maximum spice level (0-5)'),
        minRating: z.number().min(0).max(5).optional().describe('Minimum dish rating'),
        page: z.number().int().min(1).optional(),
        limit: z.number().int().min(1).max(50).optional(),
      },
    },
    async (args) => {
      try {
        const result = await getRestaurantMenu(
          args.restaurantId,
          {
            q: args.q,
            minPrice: args.minPrice,
            maxPrice: args.maxPrice,
            maxSpice: args.maxSpice,
            minRating: args.minRating,
            page: args.page,
            limit: args.limit,
            diet: user.diet,
            allergens: user.allergens,
            includeDescription: false, // Strip untrusted free-text descriptions
          },
          user
        );
        return okResult(result);
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  // 3. add_to_cart
  server.registerTool(
    'add_to_cart',
    {
      description:
        'Add a dish to the authenticated user’s cart with strict diet, allergen, budget, single-restaurant, and availability checks.',
      inputSchema: {
        dishId: z.string().min(1).describe('Dish dataset ID (e.g., D0001)'),
        quantity: z.number().int().min(1).max(20).describe('Quantity to add (integer 1-20)'),
      },
    },
    async (args) => {
      try {
        const cart = await addCartItem(user, {
          dishId: args.dishId,
          quantity: args.quantity,
        });
        return okResult({ cart });
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  // 4. view_cart
  server.registerTool(
    'view_cart',
    {
      description:
        'View the authenticated user’s current cart items, total, budget, and estimated delivery time.',
      inputSchema: {},
    },
    async () => {
      try {
        const cart = await getCart(user);
        return okResult({ cart });
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  // 5. preview_order
  server.registerTool(
    'preview_order',
    {
      description:
        'Preview the current cart order and issue a single-use, expiring confirmationId (plus highValueConfirmationId if total exceeds ₹2000). Never places an order.',
      inputSchema: {
        deliveryAddress: z
          .string()
          .min(3)
          .optional()
          .describe('Optional delivery address provided explicitly by the user'),
      },
    },
    async (args) => {
      try {
        const preview = await previewOrder(user, {
          deliveryAddress: args.deliveryAddress,
        });
        return okResult(preview);
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  // 6. place_order
  server.registerTool(
    'place_order',
    {
      description:
        'Place an order using a valid confirmationId issued by preview_order. For orders above ₹2000, the server-issued highValueConfirmationId is also required. IMPORTANT: The AI agent must obtain explicit user consent before calling this tool (and two explicit consent steps above ₹2000).',
      inputSchema: {
        confirmationId: z.string().min(1).describe('Single-use confirmationId from preview_order'),
        highValueConfirmationId: z
          .string()
          .min(1)
          .optional()
          .describe('Required server-issued second confirmation challenge for orders above ₹2000'),
        deliveryAddress: z
          .string()
          .min(3)
          .optional()
          .describe('Must match preview delivery address if provided'),
      },
    },
    async (args) => {
      try {
        const order = await placeOrder(user, {
          confirmationId: args.confirmationId,
          highValueConfirmationId: args.highValueConfirmationId,
          deliveryAddress: args.deliveryAddress,
        });
        return okResult({ order });
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  // 7. track_order
  server.registerTool(
    'track_order',
    {
      description:
        'Track the status and status history of an order owned by the authenticated user.',
      inputSchema: {
        orderId: z.string().min(1).describe('Order ID returned by place_order'),
      },
    },
    async (args) => {
      try {
        const order = await getOrderById(user, args.orderId);
        return okResult({ order });
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  // 8. cancel_order
  server.registerTool(
    'cancel_order',
    {
      description:
        'Cancel an order owned by the authenticated user while it is in PLACED or ACCEPTED status.',
      inputSchema: {
        orderId: z.string().min(1).describe('Order ID to cancel'),
      },
    },
    async (args) => {
      try {
        const order = await cancelOrder(user, args.orderId);
        return okResult({
          order,
          message: `Order ${order.orderId} is now ${order.status}.`,
        });
      } catch (error) {
        return errorResult(error);
      }
    }
  );
}
