import { Link } from 'react-router-dom';
import { formatPriceBand, getCuisineEmoji } from '../utils/constants.js';

export default function RestaurantCard({ restaurant }) {
  const deliverable = restaurant.is_deliverable !== false;
  const available = restaurant.is_currently_available;

  return (
    <Link
      to={`/restaurants/${restaurant.id}`}
      className="group bg-white rounded-2xl border border-orange-100 hover:border-orange-300 shadow-xs hover:shadow-md transition overflow-hidden flex flex-col"
    >
      <div className="h-28 bg-gradient-to-br from-orange-100 via-orange-50 to-amber-50 flex items-center justify-between px-5 relative">
        <span className="text-4xl">{getCuisineEmoji(restaurant.cuisine)}</span>
        <div className="flex flex-col items-end gap-1.5">
          <span className="inline-flex items-center gap-1 text-xs font-bold bg-green-600 text-white px-2 py-0.5 rounded-md">
            ★ {Number(restaurant.rating || 0).toFixed(1)}
          </span>
          {!deliverable ? (
            <span className="text-[11px] font-semibold bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full">
              Different city
            </span>
          ) : !available ? (
            <span className="text-[11px] font-semibold bg-red-100 text-red-700 px-2 py-0.5 rounded-full">
              Closed
            </span>
          ) : (
            <span className="text-[11px] font-semibold bg-green-100 text-green-700 px-2 py-0.5 rounded-full">
              Open
            </span>
          )}
        </div>
      </div>

      <div className="p-4 flex-1 flex flex-col">
        <h3 className="font-bold text-gray-900 group-hover:text-brand transition truncate">
          {restaurant.name}
        </h3>
        <p className="text-xs text-gray-500 mt-0.5 truncate">
          {restaurant.cuisine} • {restaurant.city}
        </p>

        <div className="mt-3 pt-3 border-t border-gray-100 flex items-center justify-between text-xs text-gray-600">
          <span className="font-semibold text-gray-800">
            {formatPriceBand(restaurant.price_band)}
          </span>
          {deliverable && restaurant.estimated_eta_minutes !== null ? (
            <span>
              ~{restaurant.estimated_eta_minutes} mins
              {restaurant.eta_is_estimated ? ' (est.)' : ''}
            </span>
          ) : (
            <span className="text-amber-700 font-medium">Not deliverable</span>
          )}
        </div>

        <p className="text-[11px] text-gray-400 mt-1.5">
          Hours: {restaurant.open_hours} IST
        </p>
      </div>
    </Link>
  );
}
