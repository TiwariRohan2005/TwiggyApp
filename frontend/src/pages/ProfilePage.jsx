import { useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { useCart } from '../context/CartContext.jsx';
import {
  SUPPORTED_ALLERGENS,
  SUPPORTED_CITIES,
  SUPPORTED_DIETS,
} from '../utils/constants.js';

export default function ProfilePage() {
  const { user, updateProfile } = useAuth();
  const { fetchCart } = useCart();

  const [form, setForm] = useState({
    city: user?.city || 'Bengaluru',
    address: user?.address || '',
    diet: user?.diet || 'veg',
    allergens: user?.allergens || [],
    budget: user?.budget ?? 500,
  });
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState({ type: '', text: '' });

  const toggleAllergen = (value) => {
    setForm((prev) => ({
      ...prev,
      allergens: prev.allergens.includes(value)
        ? prev.allergens.filter((a) => a !== value)
        : [...prev.allergens, value],
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setMsg({ type: '', text: '' });
    try {
      await updateProfile({
        city: form.city,
        address: form.address,
        diet: form.diet,
        allergens: form.allergens,
        budget: Number(form.budget) || 0,
      });
      await fetchCart();
      setMsg({ type: 'success', text: 'Profile preferences saved.' });
    } catch (err) {
      setMsg({ type: 'error', text: err.message || 'Could not update profile' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-gray-900">Profile & Safety Preferences</h1>
        <p className="text-sm text-gray-500 mt-1">
          These preferences are enforced deterministically on menus, carts, orders, and Twiggy Genie recommendations.
        </p>
      </div>

      <div className="bg-white rounded-2xl border border-orange-100 p-6 shadow-xs space-y-5">
        <div className="pb-4 border-b border-gray-100 text-sm">
          <p className="font-bold text-gray-900">{user?.name}</p>
          <p className="text-gray-500">{user?.email}</p>
        </div>

        {msg.text && (
          <div
            className={`rounded-xl px-4 py-2.5 text-sm font-medium border ${
              msg.type === 'error'
                ? 'bg-red-50 border-red-200 text-red-700'
                : 'bg-green-50 border-green-200 text-green-700'
            }`}
          >
            {msg.text}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Delivery City</label>
              <select
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm bg-white focus:outline-none focus:border-brand"
              >
                {SUPPORTED_CITIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Default Budget (₹)</label>
              <input
                type="number"
                min={0}
                value={form.budget}
                onChange={(e) => setForm({ ...form, budget: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-brand"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Delivery Address</label>
            <input
              type="text"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              placeholder="House/flat, street, landmark"
              className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-brand"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Dietary Preference</label>
            <select
              value={form.diet}
              onChange={(e) => setForm({ ...form, diet: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm bg-white focus:outline-none focus:border-brand"
            >
              {SUPPORTED_DIETS.map((d) => (
                <option key={d.value} value={d.value}>{d.label}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-2">Allergens to Exclude</label>
            <div className="flex flex-wrap gap-2">
              {SUPPORTED_ALLERGENS.map((a) => {
                const active = form.allergens.includes(a.value);
                return (
                  <button
                    key={a.value}
                    type="button"
                    onClick={() => toggleAllergen(a.value)}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition cursor-pointer ${
                      active
                        ? 'bg-orange-500 text-white border-orange-500'
                        : 'bg-white text-gray-700 border-gray-200 hover:border-orange-300'
                    }`}
                  >
                    {a.label}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="px-6 py-2.5 rounded-xl bg-brand text-white font-bold text-sm disabled:opacity-60 cursor-pointer transition"
          >
            {saving ? 'Saving...' : 'Save Preferences'}
          </button>
        </form>
      </div>
    </div>
  );
}
