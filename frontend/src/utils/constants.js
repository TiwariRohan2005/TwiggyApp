export const SUPPORTED_CITIES = [
  'Bengaluru',
  'Mumbai',
  'Delhi',
  'Hyderabad',
  'Chennai',
  'Pune',
];

export const SUPPORTED_DIETS = [
  { value: 'veg', label: 'Vegetarian' },
  { value: 'jain', label: 'Jain' },
  { value: 'eggetarian', label: 'Eggetarian' },
  { value: 'nonveg', label: 'Non-Vegetarian' },
];

export const SUPPORTED_ALLERGENS = [
  { value: 'dairy', label: 'Dairy' },
  { value: 'gluten', label: 'Gluten' },
  { value: 'soy', label: 'Soy' },
  { value: 'peanut', label: 'Peanut' },
  { value: 'tree_nut', label: 'Tree Nut' },
  { value: 'egg', label: 'Egg' },
  { value: 'shellfish', label: 'Shellfish' },
];

export const CUISINES = [
  'South Indian',
  'North Indian',
  'Chinese',
  'Biryani',
  'Street Food',
  'Healthy',
  'Seafood',
  'Desserts',
];

export const TOOL_LABELS = {
  search_restaurants: 'Searching restaurants',
  get_menu: 'Checking menu',
  add_to_cart: 'Adding item to cart',
  view_cart: 'Reviewing cart',
  preview_order: 'Preparing order preview',
  place_order: 'Placing confirmed order',
  track_order: 'Tracking order',
  cancel_order: 'Cancelling order',
};

export const ORDER_TIMELINE = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

export const STATUS_LABELS = {
  PLACED: 'Placed',
  ACCEPTED: 'Accepted',
  PREPARING: 'Preparing',
  OUT_FOR_DELIVERY: 'Out for Delivery',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
};

export function formatCurrency(amount) {
  return `₹${Number(amount || 0).toLocaleString('en-IN')}`;
}

export function formatPriceBand(band) {
  return '₹'.repeat(Math.max(1, Math.min(4, Number(band) || 1)));
}

export function getCuisineEmoji(cuisine = '') {
  const c = cuisine.toLowerCase();
  if (c.includes('south')) return '🥘';
  if (c.includes('north')) return '🍛';
  if (c.includes('chinese')) return '🍜';
  if (c.includes('biryani')) return '🍚';
  if (c.includes('street')) return '🌮';
  if (c.includes('healthy')) return '🥗';
  if (c.includes('seafood')) return '🦐';
  if (c.includes('dessert')) return '🍰';
  return '🍽️';
}
