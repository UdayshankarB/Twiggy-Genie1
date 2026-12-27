"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { usePathname } from "next/navigation";

export interface SharedUser {
  id: string;
  email: string;
  name: string;
  city: string;
  address_line: string;
  lat: number;
  lng: number;
  diet: string;
  allergens: string[];
  default_budget: number | null;
}

export interface SharedCartItem {
  dish_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens?: string[];
  prep_minutes?: number;
}

export interface SharedCartState {
  user_id: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  restaurant_open: boolean | null;
  distance_km: number | null;
  eta_minutes: number | null;
  items: SharedCartItem[];
  item_count: number;
  total_amount: number;
  requires_second_confirm: boolean;
  delivery_address: string;
  delivery_city: string;
  warnings: string[];
}

interface CartContextValue {
  user: SharedUser | null;
  authChecked: boolean;
  cart: SharedCartState | null;
  cartQuantities: Record<string, number>;
  totalCartItems: number;
  conversationId: string | null;
  setConversationId: (id: string | null) => void;
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  refreshUser: () => Promise<SharedUser | null>;
  refreshCart: () => Promise<SharedCartState | null>;
  setCartDirect: (cart: SharedCartState | null) => void;
  addDish: (
    dishId: string,
    opts?: { quantity?: number; mode?: "add" | "set"; replaceRestaurant?: boolean }
  ) => Promise<{ ok: boolean; error?: string; code?: string; cart?: SharedCartState }>;
  updateQty: (
    dishId: string,
    qty: number
  ) => Promise<{ ok: boolean; error?: string }>;
  clearLocalAuth: () => void;
}

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [user, setUser] = useState<SharedUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [cart, setCart] = useState<SharedCartState | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const refreshCart = useCallback(async () => {
    try {
      const res = await fetch("/api/cart", { cache: "no-store" });
      if (!res.ok) {
        if (res.status === 401) setCart(null);
        return null;
      }
      const data = (await res.json()) as SharedCartState;
      setCart(data);
      return data;
    } catch {
      return null;
    }
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (!res.ok) {
        setUser(null);
        setCart(null);
        setAuthChecked(true);
        return null;
      }
      const data = await res.json();
      const u = (data?.user ?? null) as SharedUser | null;
      setUser(u);
      setAuthChecked(true);
      if (u) {
        void refreshCart();
      }
      return u;
    } catch {
      setAuthChecked(true);
      return null;
    }
  }, [refreshCart]);

  useEffect(() => {
    void refreshUser();
  }, [pathname, refreshUser]);

  const addDish = useCallback(
    async (
      dishId: string,
      opts?: { quantity?: number; mode?: "add" | "set"; replaceRestaurant?: boolean }
    ) => {
      const res = await fetch("/api/cart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dish_id: dishId,
          quantity: opts?.quantity ?? 1,
          mode: opts?.mode ?? "add",
          replace_restaurant: opts?.replaceRestaurant ?? false,
          source: "genie",
          conversationId,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        return {
          ok: false,
          code: data?.error?.code,
          error:
            res.status === 401
              ? "Please log in to add dishes to your cart."
              : data?.error?.message ?? "Blocked by safety rules.",
        };
      }
      setCart(data as SharedCartState);
      return { ok: true, cart: data as SharedCartState };
    },
    [conversationId]
  );

  const updateQty = useCallback(
    async (dishId: string, qty: number) => {
      const res = await fetch("/api/cart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dish_id: dishId,
          quantity: Math.max(0, qty),
          mode: "set",
          source: "genie",
          conversationId,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        return {
          ok: false,
          error: data?.error?.message ?? "Could not update quantity.",
        };
      }
      setCart(data as SharedCartState);
      return { ok: true };
    },
    [conversationId]
  );

  const clearLocalAuth = useCallback(() => {
    setUser(null);
    setCart(null);
    setConversationId(null);
    setDrawerOpen(false);
  }, []);

  const cartQuantities = useMemo(() => {
    const map: Record<string, number> = {};
    for (const item of cart?.items ?? []) {
      map[item.dish_id] = item.quantity;
    }
    return map;
  }, [cart]);

  const totalCartItems = useMemo(
    () =>
      cart?.item_count ??
      (cart?.items ?? []).reduce((sum, i) => sum + i.quantity, 0),
    [cart]
  );

  const value = useMemo<CartContextValue>(
    () => ({
      user,
      authChecked,
      cart,
      cartQuantities,
      totalCartItems,
      conversationId,
      setConversationId,
      drawerOpen,
      setDrawerOpen,
      refreshUser,
      refreshCart,
      setCartDirect: setCart,
      addDish,
      updateQty,
      clearLocalAuth,
    }),
    [
      user,
      authChecked,
      cart,
      cartQuantities,
      totalCartItems,
      conversationId,
      drawerOpen,
      refreshUser,
      refreshCart,
      addDish,
      updateQty,
      clearLocalAuth,
    ]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error("useCart must be used within a CartProvider");
  }
  return ctx;
}
