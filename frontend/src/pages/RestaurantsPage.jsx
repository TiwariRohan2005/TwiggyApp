import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { apiRequest } from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { CUISINES, SUPPORTED_CITIES } from '../utils/constants.js';
import RestaurantCard from '../components/RestaurantCard.jsx';
import LoadingState from '../components/LoadingState.jsx';
import EmptyState from '../components/EmptyState.jsx';

export default function RestaurantsPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const [filters, setFilters] = useState({
    q: searchParams.get('q') || '',
    dish: searchParams.get('dish') || '',
    city: searchParams.get('city') || user?.city || '',
    cuisine: searchParams.get('cuisine') || '',
    minRating: searchParams.get('minRating') || '',
    maxPriceBand: searchParams.get('maxPriceBand') || '',
    maxEta: searchParams.get('maxEta') || '',
    openOnly: searchParams.get('openOnly') === 'true',
    page: Number(searchParams.get('page')) || 1,
  });

  const [data, setData] = useState({ restaurants: [], pagination: { page: 1, totalPages: 1, total: 0 } });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams();
        if (filters.q) params.set('name', filters.q);
        if (filters.dish) params.set('dish', filters.dish);
        if (filters.city) params.set('city', filters.city);
        if (filters.cuisine) params.set('cuisine', filters.cuisine);
        if (filters.minRating) params.set('minRating', filters.minRating);
        if (filters.maxPriceBand) params.set('maxPriceBand', filters.maxPriceBand);
        if (filters.maxEta) params.set('maxEta', filters.maxEta);
        if (filters.openOnly) params.set('openOnly', 'true');
        params.set('page', String(filters.page));
        params.set('limit', '12');

        const res = await apiRequest(`/api/restaurants?${params.toString()}`);
        if (active) setData(res);
      } catch (err) {
        if (active) setError(err.message || 'Could not fetch restaurants');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [filters]);

  const updateFilter = (key, value) => {
    const next = { ...filters, [key]: value, page: key === 'page' ? value : 1 };
    setFilters(next);
    const params = new URLSearchParams();
    Object.entries(next).forEach(([k, v]) => {
      if (v && v !== 1 && v !== false) params.set(k, String(v));
    });
    setSearchParams(params, { replace: true });
  };

  const resetFilters = () => {
    const next = {
      q: '',
      dish: '',
      city: user?.city || '',
      cuisine: '',
      minRating: '',
      maxPriceBand: '',
      maxEta: '',
      openOnly: false,
      page: 1,
    };
    setFilters(next);
    setSearchParams({}, { replace: true });
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-extrabold text-gray-900">Discover Restaurants</h1>
          <p className="text-xs text-gray-500 mt-0.5">
            Showing {data.pagination.total} restaurants
            {user?.diet ? ` • Diet: ${user.diet}` : ''}
            {user?.city && filters.city && filters.city !== user.city
              ? ` • Browsing ${filters.city} (delivery city is ${user.city})`
              : ''}
          </p>
        </div>
        <button
          onClick={resetFilters}
          className="text-xs font-semibold text-brand hover:underline self-start cursor-pointer"
        >
          Reset filters
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-orange-100 p-4 shadow-xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <input
          type="text"
          value={filters.q}
          onChange={(e) => updateFilter('q', e.target.value)}
          placeholder="Restaurant name..."
          className="px-3 py-2 rounded-lg border border-gray-200 text-sm focus:outline-none focus:border-brand"
        />
        <input
          type="text"
          value={filters.dish}
          onChange={(e) => updateFilter('dish', e.target.value)}
          placeholder="Contains dish..."
          className="px-3 py-2 rounded-lg border border-gray-200 text-sm focus:outline-none focus:border-brand"
        />
        <select
          value={filters.city}
          onChange={(e) => updateFilter('city', e.target.value)}
          className="px-3 py-2 rounded-lg border border-gray-200 text-sm bg-white focus:outline-none focus:border-brand"
        >
          <option value="">All cities</option>
          {SUPPORTED_CITIES.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <select
          value={filters.cuisine}
          onChange={(e) => updateFilter('cuisine', e.target.value)}
          className="px-3 py-2 rounded-lg border border-gray-200 text-sm bg-white focus:outline-none focus:border-brand"
        >
          <option value="">All cuisines</option>
          {CUISINES.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <select
          value={filters.minRating}
          onChange={(e) => updateFilter('minRating', e.target.value)}
          className="px-3 py-2 rounded-lg border border-gray-200 text-sm bg-white focus:outline-none focus:border-brand"
        >
          <option value="">Any rating</option>
          <option value="3.5">3.5+ ★</option>
          <option value="4.0">4.0+ ★</option>
          <option value="4.5">4.5+ ★</option>
        </select>
        <select
          value={filters.maxPriceBand}
          onChange={(e) => updateFilter('maxPriceBand', e.target.value)}
          className="px-3 py-2 rounded-lg border border-gray-200 text-sm bg-white focus:outline-none focus:border-brand"
        >
          <option value="">Any price band</option>
          <option value="1">₹ (Budget)</option>
          <option value="2">₹₹ (Moderate)</option>
          <option value="3">₹₹₹ (Premium)</option>
        </select>
        <input
          type="number"
          min={10}
          value={filters.maxEta}
          onChange={(e) => updateFilter('maxEta', e.target.value)}
          placeholder="Max ETA (mins)"
          className="px-3 py-2 rounded-lg border border-gray-200 text-sm focus:outline-none focus:border-brand"
        />
        <label className="inline-flex items-center gap-2 text-sm text-gray-700 font-medium px-2">
          <input
            type="checkbox"
            checked={filters.openOnly}
            onChange={(e) => updateFilter('openOnly', e.target.checked)}
            className="accent-[#FC8019] w-4 h-4"
          />
          Open & deliverable only
        </label>
      </div>

      {loading && <LoadingState label="Searching restaurants..." />}
      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-4 text-sm">
          {error}
        </div>
      )}

      {!loading && !error && data.restaurants.length === 0 && (
        <EmptyState
          title="No matching restaurants"
          description="Try broadening your filters, rating, or cuisine selection."
          action={
            <button
              onClick={resetFilters}
              className="px-4 py-2 rounded-lg bg-brand text-white text-sm font-bold cursor-pointer"
            >
              Show All
            </button>
          }
        />
      )}

      {!loading && !error && data.restaurants.length > 0 && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {data.restaurants.map((r) => (
              <RestaurantCard key={r.id} restaurant={r} />
            ))}
          </div>

          {data.pagination.totalPages > 1 && (
            <div className="flex items-center justify-center gap-3 pt-4">
              <button
                onClick={() => updateFilter('page', Math.max(1, filters.page - 1))}
                disabled={filters.page <= 1}
                className="px-4 py-2 rounded-lg border border-gray-200 bg-white text-sm font-semibold disabled:opacity-40 cursor-pointer"
              >
                Previous
              </button>
              <span className="text-xs font-semibold text-gray-600">
                Page {data.pagination.page} of {data.pagination.totalPages}
              </span>
              <button
                onClick={() => updateFilter('page', Math.min(data.pagination.totalPages, filters.page + 1))}
                disabled={filters.page >= data.pagination.totalPages}
                className="px-4 py-2 rounded-lg border border-gray-200 bg-white text-sm font-semibold disabled:opacity-40 cursor-pointer"
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
