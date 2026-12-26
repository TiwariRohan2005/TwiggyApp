import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest } from '../services/api.js';
import { useAuth } from './AuthContext.jsx';

const CartContext = createContext(null);

const EMPTY_CART = {
  restaurantId: null,
  restaurantName: null,
  items: [],
  total: 0,
  version: 1,
  etaMinutes: null,
  etaIsEstimated: null,
  budget: null,
};

export function CartProvider({ children }) {
  const { isAuthenticated } = useAuth();
  const [cart, setCart] = useState(EMPTY_CART);
  const [loading, setLoading] = useState(false);

  const fetchCart = useCallback(async () => {
    if (!isAuthenticated) {
      setCart(EMPTY_CART);
      return EMPTY_CART;
    }
    setLoading(true);
    try {
      const data = await apiRequest('/api/cart');
      setCart(data.cart || EMPTY_CART);
      return data.cart || EMPTY_CART;
    } catch {
      setCart(EMPTY_CART);
      return EMPTY_CART;
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    fetchCart();
  }, [fetchCart]);

  const addItem = async (dishId, quantity = 1) => {
    const data = await apiRequest('/api/cart/items', {
      method: 'POST',
      body: { dishId, quantity },
    });
    setCart(data.cart);
    return data.cart;
  };

  const updateItem = async (dishId, quantity) => {
    const data = await apiRequest(`/api/cart/items/${dishId}`, {
      method: 'PATCH',
      body: { quantity },
    });
    setCart(data.cart);
    return data.cart;
  };

  const removeItem = async (dishId) => {
    const data = await apiRequest(`/api/cart/items/${dishId}`, {
      method: 'DELETE',
    });
    setCart(data.cart);
    return data.cart;
  };

  const clearCart = async () => {
    const data = await apiRequest('/api/cart', {
      method: 'DELETE',
    });
    setCart(data.cart);
    return data.cart;
  };

  const setCartFromStream = useCallback((nextCart) => {
    if (nextCart) {
      setCart((prev) => ({ ...prev, ...nextCart }));
    }
  }, []);

  const itemCount = (cart.items || []).reduce((sum, item) => sum + (item.quantity || 0), 0);

  return (
    <CartContext.Provider
      value={{
        cart,
        itemCount,
        loading,
        fetchCart,
        addItem,
        updateItem,
        removeItem,
        clearCart,
        setCartFromStream,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error('useCart must be used inside CartProvider');
  }
  return ctx;
}
