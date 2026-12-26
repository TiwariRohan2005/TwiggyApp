import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiRequest, streamOrderStatus } from '../services/api.js';
import {
  formatCurrency,
  ORDER_TIMELINE,
  STATUS_LABELS,
} from '../utils/constants.js';
import StatusBadge from '../components/StatusBadge.jsx';
import LoadingState from '../components/LoadingState.jsx';

export default function OrderTrackingPage() {
  const { orderId } = useParams();
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [liveMode, setLiveMode] = useState('stream'); // 'stream' | 'polling'
  const [cancelling, setCancelling] = useState(false);

  const loadOrder = useCallback(async () => {
    try {
      const data = await apiRequest(`/api/orders/${orderId}`);
      setOrder(data.order);
      setError('');
    } catch (err) {
      setError(err.message || 'Could not load order');
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    loadOrder();
  }, [loadOrder]);

  // Prefer authenticated SSE streaming; automatically fall back to 5-second polling
  useEffect(() => {
    if (!order || order.status === 'DELIVERED' || order.status === 'CANCELLED') {
      return undefined;
    }

    const controller = new AbortController();
    let pollTimer = null;
    let active = true;

    const startPolling = () => {
      if (!active || pollTimer) return;
      setLiveMode('polling');
      pollTimer = setInterval(() => {
        loadOrder();
      }, 5000);
    };

    streamOrderStatus({
      orderId,
      signal: controller.signal,
      onOrder: (nextOrder) => {
        if (!active) return;
        setLiveMode('stream');
        setOrder(nextOrder);
      },
    }).catch((err) => {
      if (active && err.name !== 'AbortError') {
        startPolling();
      }
    });

    return () => {
      active = false;
      controller.abort();
      if (pollTimer) clearInterval(pollTimer);
    };
  }, [order?.status, orderId, loadOrder]);

  const handleCancel = async () => {
    setCancelling(true);
    setError('');
    try {
      const data = await apiRequest(`/api/orders/${orderId}/cancel`, {
        method: 'POST',
      });
      setOrder(data.order);
    } catch (err) {
      setError(err.message || 'Could not cancel order');
    } finally {
      setCancelling(false);
    }
  };

  if (loading) return <LoadingState label="Fetching live order status..." />;

  if (!order) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-12 text-center space-y-4">
        <p className="text-red-600 font-semibold">{error || 'Order not found'}</p>
        <Link to="/orders" className="text-brand font-bold hover:underline">
          ← Back to Orders
        </Link>
      </div>
    );
  }

  const currentIdx = ORDER_TIMELINE.indexOf(order.status);
  const canCancel = order.status === 'PLACED' || order.status === 'ACCEPTED';

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <Link to="/orders" className="text-xs font-semibold text-brand hover:underline">
            ← All Orders
          </Link>
          <h1 className="text-2xl font-extrabold text-gray-900 mt-1">
            Order #{order.orderId.slice(-6).toUpperCase()}
          </h1>
        </div>
        <StatusBadge status={order.status} />
      </div>

      {error && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Visual timeline */}
      <div className="bg-white rounded-2xl border border-orange-100 p-6 shadow-xs">
        {order.status === 'CANCELLED' ? (
          <div className="text-center py-4 space-y-1">
            <p className="text-red-600 font-extrabold text-lg">Order Cancelled</p>
            <p className="text-xs text-gray-500">This order will not progress further.</p>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            {ORDER_TIMELINE.map((stage, idx) => {
              const reached = idx <= currentIdx;
              return (
                <div key={stage} className="flex sm:flex-col items-center gap-2 flex-1">
                  <div
                    className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold border-2 ${
                      reached
                        ? 'bg-green-600 border-green-600 text-white'
                        : 'bg-white border-gray-300 text-gray-400'
                    }`}
                  >
                    {reached ? '✓' : idx + 1}
                  </div>
                  <span
                    className={`text-xs font-semibold text-center ${
                      reached ? 'text-gray-900' : 'text-gray-400'
                    }`}
                  >
                    {STATUS_LABELS[stage]}
                  </span>
                </div>
              );
            })}
          </div>
        )}
        {order.status !== 'DELIVERED' && order.status !== 'CANCELLED' && (
          <p className="text-[11px] text-gray-400 text-center mt-4">
            {liveMode === 'stream'
              ? 'Live SSE stream connected'
              : 'Fallback polling every 5 seconds'}
          </p>
        )}
      </div>

      {/* Order details */}
      <div className="bg-white rounded-2xl border border-orange-100 p-6 shadow-xs space-y-4">
        <h2 className="font-extrabold text-gray-900">Order Details</h2>
        <div className="space-y-1.5 text-sm">
          {(order.items || []).map((item) => (
            <div key={item.dishId} className="flex justify-between">
              <span className="text-gray-700">
                {item.name} × {item.quantity}
              </span>
              <span className="font-semibold text-gray-900">
                {formatCurrency(item.price * item.quantity)}
              </span>
            </div>
          ))}
        </div>
        <div className="border-t border-gray-100 pt-3 flex justify-between font-extrabold text-gray-900">
          <span>Total</span>
          <span>{formatCurrency(order.total)}</span>
        </div>
        <p className="text-xs text-gray-500">
          <span className="font-semibold text-gray-700">Delivery Address:</span>{' '}
          {order.deliveryAddress}
        </p>

        {canCancel && (
          <button
            onClick={handleCancel}
            disabled={cancelling}
            className="px-4 py-2 rounded-xl border border-red-300 text-red-600 hover:bg-red-50 text-xs font-bold disabled:opacity-50 cursor-pointer"
          >
            {cancelling ? 'Cancelling...' : 'Cancel Order'}
          </button>
        )}
      </div>

      {/* Status history */}
      <div className="bg-white rounded-2xl border border-orange-100 p-6 shadow-xs space-y-3">
        <h2 className="font-extrabold text-gray-900">Status History</h2>
        <ul className="space-y-2 text-xs">
          {(order.statusHistory || []).map((entry, idx) => (
            <li key={idx} className="flex items-center justify-between text-gray-700">
              <StatusBadge status={entry.status} />
              <span className="text-gray-400">
                {new Date(entry.updatedAt).toLocaleTimeString()}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
