import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiRequest } from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { CUISINES, getCuisineEmoji } from '../utils/constants.js';
import RestaurantCard from '../components/RestaurantCard.jsx';
import LoadingState from '../components/LoadingState.jsx';

export default function HomePage() {
  const { user, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [popular, setPopular] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const cityParam = user?.city ? `?city=${encodeURIComponent(user.city)}&limit=8&minRating=4.2` : '?limit=8&minRating=4.2';
        const data = await apiRequest(`/api/restaurants${cityParam}`);
        if (active) setPopular(data.restaurants || []);
      } catch (err) {
        if (active) setError(err.message || 'Could not load restaurants');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [user?.city]);

  const handleSearch = (e) => {
    e.preventDefault();
    const q = search.trim();
    navigate(q ? `/restaurants?q=${encodeURIComponent(q)}` : '/restaurants');
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-10">
      {/* Hero section */}
      <section className="rounded-3xl bg-gradient-to-br from-[#FC8019] via-orange-500 to-amber-500 text-white p-8 sm:p-12 shadow-lg">
        <div className="max-w-2xl space-y-5">
          <div className="inline-flex items-center gap-2 bg-white/20 backdrop-blur-xs px-3 py-1 rounded-full text-xs font-semibold">
            <span>📍 {user?.city || '6 Indian Cities'}</span>
            {user?.diet && <span>• {user.diet.toUpperCase()}</span>}
          </div>

          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-tight">
            Craving something safe & delicious? Just ask <span className="underline decoration-white/60">Genie</span>.
          </h1>
          <p className="text-orange-50 text-sm sm:text-base leading-relaxed">
            Discover restaurants across Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, and Pune with
            automatic diet, allergen, and budget guardrails powered by Gemini & MCP.
          </p>

          <form onSubmit={handleSearch} className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search restaurants or dishes..."
              className="flex-1 px-4 py-3 rounded-xl bg-white text-gray-900 placeholder:text-gray-400 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-white/70"
            />
            <button
              type="submit"
              className="px-6 py-3 rounded-xl bg-gray-900 hover:bg-gray-800 text-white text-sm font-bold transition cursor-pointer"
            >
              Search
            </button>
          </form>

          <div className="flex flex-wrap gap-3 pt-1">
            <Link
              to={isAuthenticated ? '/genie' : '/login'}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white text-brand font-extrabold text-sm shadow-sm hover:bg-orange-50 transition"
            >
              ✨ Ask Genie
            </Link>
            <Link
              to="/restaurants"
              className="inline-flex items-center px-5 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white font-bold text-sm transition"
            >
              Browse All Restaurants
            </Link>
          </div>
        </div>
      </section>

      {/* Cuisine categories */}
      <section>
        <h2 className="text-xl font-extrabold text-gray-900 mb-4">Explore Cuisines</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
          {CUISINES.map((cuisine) => (
            <Link
              key={cuisine}
              to={`/restaurants?cuisine=${encodeURIComponent(cuisine)}`}
              className="bg-white border border-orange-100 hover:border-orange-300 rounded-2xl p-3 text-center shadow-xs hover:shadow-sm transition"
            >
              <div className="text-2xl mb-1">{getCuisineEmoji(cuisine)}</div>
              <p className="text-xs font-semibold text-gray-800 truncate">{cuisine}</p>
            </Link>
          ))}
        </div>
      </section>

      {/* Popular restaurants */}
      <section>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-extrabold text-gray-900">
            Popular Restaurants {user?.city ? `in ${user.city}` : ''}
          </h2>
          <Link to="/restaurants" className="text-sm font-bold text-brand hover:underline">
            View all →
          </Link>
        </div>

        {loading && <LoadingState label="Loading top restaurants..." />}
        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-4 text-sm">
            {error}
          </div>
        )}
        {!loading && !error && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {popular.map((r) => (
              <RestaurantCard key={r.id} restaurant={r} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
