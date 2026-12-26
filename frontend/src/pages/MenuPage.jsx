import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { apiRequest } from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useCart } from '../context/CartContext.jsx';
import { formatCurrency, formatPriceBand, getCuisineEmoji } from '../utils/constants.js';
import DishCard from '../components/DishCard.jsx';
import LoadingState from '../components/LoadingState.jsx';
import EmptyState from '../components/EmptyState.jsx';

export default function MenuPage() {
  const { restaurantId } = useParams();
  const navigate = useNavigate();
  const { isAuthenticated, user } = useAuth();
  const { cart, addItem, updateItem, removeItem } = useCart();

  const [menuData, setMenuData] = useState(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyDishId, setBusyDishId] = useState('');
  const [error, setError] = useState('');
  const [actionMsg, setActionMsg] = useState({ type: '', text: '' });

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const res = await apiRequest(`/api/restaurants/${restaurantId}/menu`);
        if (active) setMenuData(res);
      } catch (err) {
        if (active) setError(err.message || 'Could not load menu');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [restaurantId]);

  const getCartQty = (dishId) => {
    if (cart.restaurantId !== restaurantId) return 0;
    const item = (cart.items || []).find((i) => i.dishId === dishId);
    return item ? item.quantity : 0;
  };

  const handleAdd = async (dishId) => {
    if (!isAuthenticated) {
      navigate('/login', { state: { from: `/restaurants/${restaurantId}` } });
      return;
    }
    setBusyDishId(dishId);
    setActionMsg({ type: '', text: '' });
    try {
      await addItem(dishId, 1);
      setActionMsg({ type: 'success', text: 'Added to cart.' });
    } catch (err) {
      setActionMsg({ type: 'error', text: err.message || 'Could not add dish' });
    } finally {
      setBusyDishId('');
    }
  };

  const handleUpdateQty = async (dishId, nextQty) => {
    setBusyDishId(dishId);
    setActionMsg({ type: '', text: '' });
    try {
      if (nextQty <= 0) {
        await removeItem(dishId);
      } else {
        await updateItem(dishId, nextQty);
      }
    } catch (err) {
      setActionMsg({ type: 'error', text: err.message || 'Could not update cart' });
    } finally {
      setBusyDishId('');
    }
  };

  if (loading) return <LoadingState label="Loading menu..." />;
  if (error) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-10">
        <EmptyState
          icon="⚠️"
          title="Restaurant unavailable"
          description={error}
          action={
            <Link to="/restaurants" className="px-4 py-2 rounded-lg bg-brand text-white text-sm font-bold">
              Back to Restaurants
            </Link>
          }
        />
      </div>
    );
  }

  const { restaurant, dishes = [], filteredOutCount = 0 } = menuData;
  const isAvailable = restaurant.is_currently_available && restaurant.is_deliverable !== false;
  const filteredDishes = dishes.filter((d) =>
    d.name.toLowerCase().includes(search.trim().toLowerCase())
  );

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Restaurant header */}
      <div className="bg-white rounded-2xl border border-orange-100 p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-2xl bg-orange-50 flex items-center justify-center text-3xl shrink-0">
            {getCuisineEmoji(restaurant.cuisine)}
          </div>
          <div>
            <h1 className="text-2xl font-extrabold text-gray-900">{restaurant.name}</h1>
            <p className="text-sm text-gray-500">
              {restaurant.cuisine} • {restaurant.city} • {formatPriceBand(restaurant.price_band)}
            </p>
            <p className="text-xs text-gray-400 mt-1">
              Hours: {restaurant.open_hours} IST
              {restaurant.is_deliverable !== false && restaurant.estimated_eta_minutes !== null
                ? ` • ETA ~${restaurant.estimated_eta_minutes} mins${restaurant.eta_is_estimated ? ' (est.)' : ''}`
                : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-col items-start sm:items-end gap-2">
          <span className="inline-flex items-center gap-1 text-sm font-bold bg-green-600 text-white px-3 py-1 rounded-lg">
            ★ {Number(restaurant.rating || 0).toFixed(1)}
          </span>
          {!isAvailable && (
            <span className="text-xs font-semibold text-red-700 bg-red-50 border border-red-200 px-2.5 py-1 rounded-full">
              {restaurant.availability_reason || 'Currently unavailable'}
            </span>
          )}
        </div>
      </div>

      {filteredOutCount > 0 && (
        <div className="rounded-xl bg-green-50 border border-green-200 px-4 py-2.5 text-xs text-green-800 font-medium">
          Safety filter active: {filteredOutCount} dish(es) hidden based on your{' '}
          {user?.diet || 'dietary'} and allergen preferences.
        </div>
      )}

      {actionMsg.text && (
        <div
          className={`rounded-xl px-4 py-2.5 text-sm font-medium border ${
            actionMsg.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-700'
              : 'bg-green-50 border-green-200 text-green-700'
          }`}
        >
          {actionMsg.text}
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search dishes in this menu..."
          className="flex-1 px-3.5 py-2 rounded-xl border border-gray-200 bg-white text-sm focus:outline-none focus:border-brand"
        />
        {cart.items?.length > 0 && (
          <Link
            to="/cart"
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-brand text-white text-sm font-bold"
          >
            View Cart ({cart.items.reduce((s, i) => s + i.quantity, 0)}) • {formatCurrency(cart.total)}
          </Link>
        )}
      </div>

      {filteredDishes.length === 0 ? (
        <EmptyState
          title="No safe dishes match"
          description="Try clearing your dish search or updating your preferences in Profile."
        />
      ) : (
        <div className="space-y-3">
          {filteredDishes.map((dish) => (
            <DishCard
              key={dish.id}
              dish={dish}
              quantityInCart={getCartQty(dish.id)}
              disabled={!isAvailable}
              busy={busyDishId === dish.id}
              onAdd={handleAdd}
              onUpdateQuantity={handleUpdateQty}
            />
          ))}
        </div>
      )}
    </div>
  );
}
