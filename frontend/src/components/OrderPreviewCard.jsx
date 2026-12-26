import { formatCurrency } from '../utils/constants.js';

export default function OrderPreviewCard({
  preview,
  confirmationState,
  busy = false,
  onConfirm,
  onDecline,
}) {
  if (!preview) return null;

  const isHighValue =
    confirmationState === 'AWAITING_HIGH_VALUE_CONFIRMATION' ||
    preview.requiresSecondConfirmation;

  return (
    <div className="rounded-xl border border-orange-200 bg-orange-50/60 p-4 space-y-3 text-sm">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-orange-700">
            Order Preview
          </p>
          <h4 className="font-bold text-gray-900">{preview.restaurantName || preview.restaurantId}</h4>
        </div>
        <span className="font-extrabold text-gray-900">{formatCurrency(preview.total)}</span>
      </div>

      {Array.isArray(preview.items) && preview.items.length > 0 && (
        <ul className="space-y-1 text-xs text-gray-700 border-y border-orange-100 py-2">
          {preview.items.map((item) => (
            <li key={item.dishId} className="flex justify-between gap-2">
              <span>
                {item.name} × {item.quantity}
              </span>
              <span className="font-semibold">{formatCurrency(item.subtotal)}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="text-xs text-gray-600 space-y-1">
        {preview.deliveryAddress && (
          <p>
            <span className="font-semibold text-gray-800">Address:</span> {preview.deliveryAddress}
          </p>
        )}
        {preview.etaMinutes !== undefined && preview.etaMinutes !== null && (
          <p>
            <span className="font-semibold text-gray-800">ETA:</span> ~{preview.etaMinutes} mins
            {preview.etaIsEstimated ? ' (est.)' : ''}
          </p>
        )}
        {isHighValue && (
          <p className="text-amber-800 bg-amber-100/80 border border-amber-200 rounded-lg px-2.5 py-1.5 font-medium">
            High-value order (&gt; ₹2,000): two separate explicit confirmations are required before placement.
          </p>
        )}
      </div>

      {(onConfirm || onDecline) &&
        (confirmationState === 'AWAITING_CONFIRMATION' ||
          confirmationState === 'AWAITING_HIGH_VALUE_CONFIRMATION') && (
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={onConfirm}
              disabled={busy}
              className="flex-1 px-3 py-2 rounded-lg bg-green-600 hover:bg-green-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer transition"
            >
              {isHighValue ? 'Confirm Step' : 'Confirm Order'}
            </button>
            <button
              type="button"
              onClick={onDecline}
              disabled={busy}
              className="flex-1 px-3 py-2 rounded-lg bg-white border border-gray-300 hover:border-red-400 hover:text-red-600 text-gray-700 text-xs font-bold disabled:opacity-50 cursor-pointer transition"
            >
              Decline
            </button>
          </div>
        )}
    </div>
  );
}
