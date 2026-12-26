import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../services/api.js';
import { formatCurrency } from '../utils/constants.js';
import StatusBadge from '../components/StatusBadge.jsx';
import LoadingState from '../components/LoadingState.jsx';
import EmptyState from '../components/EmptyState.jsx';

export default function OrdersPage() {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const data = await apiRequest('/api/orders');
        if (active) setOrders(data.orders || []);
      } catch (err) {
        if (active) setError(err.message || 'Could not load orders');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  if (loading) return <LoadingState label="Loading your orders..." />;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <h1 className="text-2xl font-extrabold text-gray-900">Order History</h1>

      {error && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {orders.length === 0 ? (
        <EmptyState
          icon="📦"
          title="No orders yet"
          description="Place your first order from a restaurant menu or through Twiggy Genie."
          action={
            <Link to="/restaurants" className="px-4 py-2 rounded-xl bg-brand text-white text-sm font-bold">
              Explore Restaurants
            </Link>
          }
        />
      ) : (
        <div className="space-y-4">
          {orders.map((order) => (
            <div
              key={order.orderId}
              className="bg-white rounded-2xl border border-orange-100 p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-gray-900">Order #{order.orderId.slice(-6).toUpperCase()}</span>
                  <StatusBadge status={order.status} />
                </div>
                <p className="text-xs text-gray-500">
                  Restaurant: {order.restaurantId} • {new Date(order.createdAt).toLocaleString()}
                </p>
                <p className="text-sm text-gray-700">
                  {(order.items || []).map((i) => `${i.name} × ${i.quantity}`).join(', ')}
                </p>
              </div>

              <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                <span className="text-lg font-extrabold text-gray-900">
                  {formatCurrency(order.total)}
                </span>
                <Link
                  to={`/orders/${order.orderId}`}
                  className="px-4 py-1.5 rounded-lg border border-brand text-brand hover:bg-[#FC8019] hover:text-white text-xs font-bold transition"
                >
                  Track Order
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
