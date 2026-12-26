import { formatCurrency } from '../utils/constants.js';

function DietDot({ vegType }) {
  const isVeg = vegType === 'veg';
  const isEgg = vegType === 'egg';
  const borderColor = isVeg ? 'border-green-600' : isEgg ? 'border-amber-500' : 'border-red-600';
  const dotColor = isVeg ? 'bg-green-600' : isEgg ? 'bg-amber-500' : 'bg-red-600';
  const label = isVeg ? 'Veg' : isEgg ? 'Egg' : 'Non-Veg';

  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-600" title={label}>
      <span className={`w-3.5 h-3.5 border ${borderColor} rounded-xs flex items-center justify-center`}>
        <span className={`w-2 h-2 rounded-full ${dotColor}`} />
      </span>
      {label}
    </span>
  );
}

export default function DishCard({
  dish,
  quantityInCart = 0,
  disabled = false,
  busy = false,
  onAdd,
  onUpdateQuantity,
}) {
  return (
    <div className="bg-white rounded-2xl border border-orange-100 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
      <div className="flex-1 min-w-0">
        <div className="flex flex-wrap items-center gap-2 mb-1">
          <DietDot vegType={dish.veg_type} />
          {dish.jain_friendly && (
            <span className="text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-full">
              Jain
            </span>
          )}
          <span className="text-[11px] font-semibold bg-gray-50 text-gray-600 px-2 py-0.5 rounded-full">
            Spice {dish.spice_level}/5
          </span>
          <span className="text-[11px] text-gray-500">
            Prep ~{dish.prep_minutes} min
          </span>
        </div>

        <h4 className="font-bold text-gray-900">{dish.name}</h4>
        <div className="flex flex-wrap items-center gap-3 mt-1 text-sm">
          <span className="font-extrabold text-gray-900">{formatCurrency(dish.price)}</span>
          <span className="text-xs font-semibold text-green-700">
            ★ {Number(dish.rating || 0).toFixed(1)}
          </span>
        </div>

        {dish.allergens && dish.allergens.length > 0 && (
          <p className="text-xs text-amber-700 mt-1.5">
            Contains: {dish.allergens.map((a) => a.replace('_', ' ')).join(', ')}
          </p>
        )}
      </div>

      <div className="shrink-0 flex items-center">
        {quantityInCart > 0 ? (
          <div className="inline-flex items-center border border-brand rounded-lg overflow-hidden bg-orange-50">
            <button
              onClick={() => onUpdateQuantity?.(dish.id, quantityInCart - 1)}
              disabled={busy || disabled}
              className="px-3 py-1.5 text-brand font-bold hover:bg-orange-100 disabled:opacity-50 cursor-pointer"
            >
              −
            </button>
            <span className="px-3 py-1.5 text-sm font-bold text-gray-900 bg-white">
              {quantityInCart}
            </span>
            <button
              onClick={() => onUpdateQuantity?.(dish.id, quantityInCart + 1)}
              disabled={busy || disabled}
              className="px-3 py-1.5 text-brand font-bold hover:bg-orange-100 disabled:opacity-50 cursor-pointer"
            >
              +
            </button>
          </div>
        ) : (
          <button
            onClick={() => onAdd?.(dish.id)}
            disabled={busy || disabled}
            className="px-4 py-2 rounded-lg text-sm font-bold border border-brand text-brand hover:bg-[#FC8019] hover:text-white disabled:opacity-50 disabled:cursor-not-allowed transition cursor-pointer"
          >
            {busy ? 'Adding...' : 'Add'}
          </button>
        )}
      </div>
    </div>
  );
}
