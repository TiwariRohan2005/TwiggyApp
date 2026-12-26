import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useCart } from '../context/CartContext.jsx';
import { apiRequest } from '../services/api.js';
import { formatCurrency } from '../utils/constants.js';
import EmptyState from '../components/EmptyState.jsx';

export default function CartPage() {
  const { user } = useAuth();
  const { cart, fetchCart, updateItem, removeItem, clearCart } = useCart();
  const navigate = useNavigate();

  const [address, setAddress] = useState(user?.address || '');
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(null);
  const [hvStep, setHvStep] = useState(false); // 2nd confirmation step for orders > ₹2000
  const [placing, setPlacing] = useState(false);

  const items = cart.items || [];
  const budget = typeof user?.budget === 'number' ? user.budget : null;
  const remaining = budget !== null ? budget - (cart.total || 0) : null;

  const handleQty = async (dishId, nextQty) => {
    setBusyId(dishId);
    setError('');
    setPreview(null);
    setHvStep(false);
    try {
      if (nextQty <= 0) {
        await removeItem(dishId);
      } else {
        await updateItem(dishId, nextQty);
      }
    } catch (err) {
      setError(err.message || 'Could not update cart');
    } finally {
      setBusyId('');
    }
  };

  const handleClear = async () => {
    setError('');
    setPreview(null);
    setHvStep(false);
    try {
      await clearCart();
    } catch (err) {
      setError(err.message || 'Could not clear cart');
    }
  };

  const handlePreview = async () => {
    setError('');
    setHvStep(false);
    try {
      const data = await apiRequest('/api/orders/preview', {
        method: 'POST',
        body: { deliveryAddress: address.trim() || undefined },
      });
      setPreview(data);
    } catch (err) {
      setError(err.message || 'Could not preview order');
    }
  };

  const handleConfirmPlace = async () => {
    if (!preview || placing) return;

    // Orders > ₹2000 require a second distinct confirmation step before calling place
    if (preview.requiresSecondConfirmation && !hvStep) {
      setHvStep(true);
      return;
    }

    setPlacing(true);
    setError('');
    try {
      const res = await apiRequest('/api/orders/place', {
        method: 'POST',
        body: {
          confirmationId: preview.confirmationId,
          ...(preview.requiresSecondConfirmation
            ? { highValueConfirmationId: preview.highValueConfirmationId }
            : {}),
          deliveryAddress: preview.deliveryAddress,
        },
      });
      await fetchCart();
      navigate(`/orders/${res.order.orderId}`, { replace: true });
    } catch (err) {
      setError(err.message || 'Could not place order');
      setPreview(null);
      setHvStep(false);
    } finally {
      setPlacing(false);
    }
  };

  if (items.length === 0) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-12">
        <EmptyState
          icon="🛒"
          title="Your cart is empty"
          description="Browse restaurants or ask Twiggy Genie to find a safe meal for you."
          action={
            <div className="flex flex-wrap justify-center gap-3">
              <Link to="/restaurants" className="px-4 py-2 rounded-xl bg-brand text-white text-sm font-bold">
                Browse Restaurants
              </Link>
              <Link to="/genie" className="px-4 py-2 rounded-xl border border-brand text-brand text-sm font-bold">
                ✨ Ask Genie
              </Link>
            </div>
          }
        />
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-extrabold text-gray-900">Your Cart</h1>
          <p className="text-sm text-gray-500">
            From <Link to={`/restaurants/${cart.restaurantId}`} className="text-brand font-bold hover:underline">{cart.restaurantName || cart.restaurantId}</Link>
          </p>
        </div>
        <button
          onClick={handleClear}
          className="text-xs font-semibold text-red-600 hover:underline cursor-pointer"
        >
          Clear cart
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700 font-medium">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Items list */}
        <div className="lg:col-span-2 space-y-3">
          {items.map((item) => (
            <div
              key={item.dishId}
              className="bg-white rounded-2xl border border-orange-100 p-4 flex items-center justify-between gap-4 shadow-xs"
            >
              <div className="min-w-0">
                <h3 className="font-bold text-gray-900 truncate">{item.name}</h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  {formatCurrency(item.price)} each • Subtotal:{' '}
                  <span className="font-bold text-gray-800">{formatCurrency(item.subtotal)}</span>
                </p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <div className="inline-flex items-center border border-brand rounded-lg overflow-hidden bg-orange-50">
                  <button
                    onClick={() => handleQty(item.dishId, item.quantity - 1)}
                    disabled={busyId === item.dishId}
                    className="px-2.5 py-1 text-brand font-bold hover:bg-orange-100 cursor-pointer"
                  >
                    −
                  </button>
                  <span className="px-2.5 py-1 text-sm font-bold bg-white">{item.quantity}</span>
                  <button
                    onClick={() => handleQty(item.dishId, item.quantity + 1)}
                    disabled={busyId === item.dishId}
                    className="px-2.5 py-1 text-brand font-bold hover:bg-orange-100 cursor-pointer"
                  >
                    +
                  </button>
                </div>
                <button
                  onClick={() => handleQty(item.dishId, 0)}
                  disabled={busyId === item.dishId}
                  className="text-xs font-semibold text-red-500 hover:text-red-700 cursor-pointer"
                >
                  Remove
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Summary & Checkout */}
        <div className="bg-white rounded-2xl border border-orange-100 p-5 shadow-xs space-y-4 h-fit">
          <h2 className="font-extrabold text-gray-900">Order Summary</h2>

          <div className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-gray-600">Total (DB prices)</span>
              <span className="font-extrabold text-gray-900">{formatCurrency(cart.total)}</span>
            </div>
            {budget !== null && (
              <>
                <div className="flex justify-between text-xs text-gray-500">
                  <span>Your budget</span>
                  <span>{formatCurrency(budget)}</span>
                </div>
                <div className="flex justify-between text-xs font-semibold">
                  <span className="text-gray-500">Remaining budget</span>
                  <span className={remaining < 0 ? 'text-red-600' : 'text-green-700'}>
                    {formatCurrency(remaining)}
                  </span>
                </div>
              </>
            )}
            {cart.etaMinutes && (
              <div className="flex justify-between text-xs text-gray-500">
                <span>Estimated delivery</span>
                <span>~{cart.etaMinutes} mins{cart.etaIsEstimated ? ' (est.)' : ''}</span>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">
              Delivery Address
            </label>
            <input
              type="text"
              value={address}
              onChange={(e) => {
                setAddress(e.target.value);
                setPreview(null);
                setHvStep(false);
              }}
              placeholder="House/flat, street, area"
              className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm focus:outline-none focus:border-brand"
            />
          </div>

          {!preview ? (
            <button
              onClick={handlePreview}
              className="w-full py-2.5 rounded-xl bg-brand text-white font-bold text-sm cursor-pointer transition"
            >
              Preview Order
            </button>
          ) : (
            <div className="rounded-xl border border-orange-200 bg-orange-50/70 p-4 space-y-3 text-xs">
              <p className="font-bold text-orange-800 uppercase tracking-wide">
                {hvStep ? 'Final High-Value Confirmation (Step 2/2)' : 'Confirm Order Preview'}
              </p>
              <p className="text-gray-700">
                Total: <strong>{formatCurrency(preview.total)}</strong> • ETA: ~{preview.etaMinutes} mins
              </p>
              <p className="text-gray-700">Address: {preview.deliveryAddress}</p>
              {preview.requiresSecondConfirmation && !hvStep && (
                <p className="text-amber-800 bg-amber-100 border border-amber-200 rounded-lg p-2 font-medium">
                  This order exceeds ₹2,000. You will be asked to confirm a second time.
                </p>
              )}
              <div className="flex gap-2">
                <button
                  onClick={handleConfirmPlace}
                  disabled={placing}
                  className="flex-1 py-2 rounded-lg bg-green-600 hover:bg-green-700 text-white font-bold disabled:opacity-60 cursor-pointer"
                >
                  {placing
                    ? 'Placing...'
                    : preview.requiresSecondConfirmation && !hvStep
                      ? 'Continue to Final Confirm'
                      : 'Confirm & Place Order'}
                </button>
                <button
                  onClick={() => {
                    setPreview(null);
                    setHvStep(false);
                  }}
                  disabled={placing}
                  className="px-3 py-2 rounded-lg bg-white border border-gray-300 text-gray-700 font-bold cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          <p className="text-[11px] text-gray-400 text-center">
            No real payment is processed in this mini project.
          </p>
        </div>
      </div>
    </div>
  );
}
