import { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useCart } from '../context/CartContext.jsx';

export default function Navbar() {
  const { user, isAuthenticated, logout } = useAuth();
  const { itemCount } = useCart();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);

  const handleLogout = () => {
    logout();
    setMenuOpen(false);
    navigate('/');
  };

  const linkClass = ({ isActive }) =>
    `text-sm font-semibold px-3 py-2 rounded-lg transition ${
      isActive ? 'text-brand bg-orange-50' : 'text-gray-700 hover:text-brand'
    }`;

  return (
    <header className="sticky top-0 z-40 bg-white border-b border-orange-100 shadow-xs">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Link to="/" className="flex items-center gap-2.5 shrink-0">
            <span className="w-9 h-9 rounded-xl bg-brand text-white font-extrabold flex items-center justify-center shadow-xs">
              TG
            </span>
            <span className="text-xl font-extrabold tracking-tight text-gray-900">
              Twiggy <span className="text-brand">Genie</span>
            </span>
          </Link>

          {user?.city && (
            <Link
              to="/profile"
              className="hidden md:inline-flex items-center gap-1.5 text-xs font-semibold bg-orange-50 text-orange-700 border border-orange-100 px-2.5 py-1 rounded-full hover:bg-orange-100 transition"
              title="Change delivery city in Profile"
            >
              <span>📍</span>
              <span>{user.city}</span>
            </Link>
          )}
        </div>

        {/* Desktop nav */}
        <nav className="hidden md:flex items-center gap-1">
          <NavLink to="/restaurants" className={linkClass}>
            Restaurants
          </NavLink>
          {isAuthenticated && (
            <>
              <NavLink to="/genie" className={linkClass}>
                ✨ Ask Genie
              </NavLink>
              <NavLink to="/orders" className={linkClass}>
                Orders
              </NavLink>
              <NavLink to="/cart" className={linkClass}>
                Cart
                {itemCount > 0 && (
                  <span className="ml-1.5 inline-flex items-center justify-center min-w-5 h-5 px-1 text-xs rounded-full bg-brand text-white">
                    {itemCount}
                  </span>
                )}
              </NavLink>
              <NavLink to="/profile" className={linkClass}>
                Profile
              </NavLink>
              <button
                onClick={handleLogout}
                className="ml-2 text-sm font-semibold text-gray-600 hover:text-red-600 px-3 py-2 rounded-lg transition cursor-pointer"
              >
                Logout
              </button>
            </>
          )}
          {!isAuthenticated && (
            <>
              <NavLink to="/login" className={linkClass}>
                Login
              </NavLink>
              <Link
                to="/register"
                className="ml-2 text-sm font-semibold bg-brand text-white px-4 py-2 rounded-lg transition"
              >
                Sign Up
              </Link>
            </>
          )}
        </nav>

        {/* Mobile menu toggle */}
        <button
          onClick={() => setMenuOpen((v) => !v)}
          className="md:hidden p-2 rounded-lg text-gray-700 hover:bg-orange-50 cursor-pointer"
          aria-label="Toggle navigation menu"
        >
          {menuOpen ? '✕' : '☰'}
        </button>
      </div>

      {menuOpen && (
        <nav className="md:hidden bg-white border-t border-orange-100 px-4 py-3 flex flex-col gap-1">
          <NavLink to="/restaurants" className={linkClass} onClick={() => setMenuOpen(false)}>
            Restaurants
          </NavLink>
          {isAuthenticated ? (
            <>
              <NavLink to="/genie" className={linkClass} onClick={() => setMenuOpen(false)}>
                ✨ Ask Genie
              </NavLink>
              <NavLink to="/orders" className={linkClass} onClick={() => setMenuOpen(false)}>
                Orders
              </NavLink>
              <NavLink to="/cart" className={linkClass} onClick={() => setMenuOpen(false)}>
                Cart ({itemCount})
              </NavLink>
              <NavLink to="/profile" className={linkClass} onClick={() => setMenuOpen(false)}>
                Profile {user?.city ? `(${user.city})` : ''}
              </NavLink>
              <button
                onClick={handleLogout}
                className="text-left text-sm font-semibold text-red-600 px-3 py-2 rounded-lg hover:bg-red-50 cursor-pointer"
              >
                Logout
              </button>
            </>
          ) : (
            <>
              <NavLink to="/login" className={linkClass} onClick={() => setMenuOpen(false)}>
                Login
              </NavLink>
              <NavLink to="/register" className={linkClass} onClick={() => setMenuOpen(false)}>
                Sign Up
              </NavLink>
            </>
          )}
        </nav>
      )}
    </header>
  );
}
