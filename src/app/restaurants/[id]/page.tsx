"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Star,
  Clock,
  MapPin,
  Ban,
  ChevronDown,
  Loader2,
  ShieldCheck,
  Search,
  ShoppingBag,
} from "lucide-react";
import { CuisineBanner } from "@/components/TwiggyLogo";
import { DishCard, type MenuDishCardData } from "@/components/ChatCards";
import { useCart } from "@/components/CartProvider";

interface RestaurantDetail {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  untrusted_description: string;
  rating: number;
  open_hours: string;
  is_open: boolean;
  accepting_orders: boolean;
  closed_reason?: string;
  price_band: number;
  distance_km: number;
}

export default function RestaurantPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const restaurantId = params.id;
  const { user, cart, cartQuantities, totalCartItems, conversationId, addDish } = useCart();

  const [restaurant, setRestaurant] = useState<RestaurantDetail | null>(null);
  const [dishes, setDishes] = useState<MenuDishCardData[]>([]);
  const [totalMatching, setTotalMatching] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeDiet, setActiveDiet] = useState("nonveg");
  const [activeAllergens, setActiveAllergens] = useState<string[]>([]);
  const [personalized, setPersonalized] = useState(false);
  const [dishFilter, setDishFilter] = useState<"all" | "safe" | "veg">("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [toast, setToast] = useState<string | null>(null);

  const loadPage = useCallback(
    async (offset: number, append: boolean) => {
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams({
          offset: String(offset),
          limit: "10",
        });
        if (conversationId) qs.set("conversationId", conversationId);
        const res = await fetch(
          `/api/catalog/restaurants/${encodeURIComponent(restaurantId)}?${qs.toString()}`,
          { cache: "no-store" }
        );
        const data = await res.json();
        if (!res.ok) {
          setError(data?.error?.message ?? "Restaurant not found.");
          return;
        }
        setRestaurant(data.restaurant);
        setActiveDiet(data.active_diet);
        setActiveAllergens(data.active_allergens ?? []);
        setPersonalized(Boolean(data.personalized));
        setTotalMatching(data.total_matching ?? data.total_dishes ?? 0);
        setHasMore(Boolean(data.has_more));
        setDishes((prev) => {
          if (!append) return data.dishes ?? [];
          const seen = new Set(prev.map((d) => d.id));
          return [...prev, ...(data.dishes ?? []).filter((d: MenuDishCardData) => !seen.has(d.id))];
        });
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [restaurantId, conversationId]
  );

  useEffect(() => {
    void loadPage(0, false);
  }, [loadPage]);

  async function handleAdd(dishId: string): Promise<{ ok: boolean; error?: string }> {
    if (!user) {
      router.push("/login");
      return { ok: false, error: "Please log in to add dishes." };
    }
    const res = await addDish(dishId, { quantity: 1, mode: "add" });
    if (!res.ok && res.code === "DIFFERENT_RESTAURANT") {
      setToast(res.error ?? "Your cart has items from another restaurant.");
      return { ok: false, error: res.error };
    }
    if (res.ok) {
      setToast(null);
    }
    return { ok: res.ok, error: res.error };
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-44 animate-pulse rounded-3xl bg-[#E4DFD3]" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-32 animate-pulse rounded-2xl bg-[#E4DFD3]" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !restaurant) {
    return (
      <div className="card space-y-3 p-8 text-center">
        <h1 className="text-lg font-bold text-[#15211C]">Restaurant unavailable</h1>
        <p className="text-sm text-[#58665F]">{error ?? "Could not find this restaurant."}</p>
        <Link href="/" className="btn-primary inline-flex items-center gap-2 text-sm">
          <ArrowLeft className="h-4 w-4" /> Back to Explore
        </Link>
      </div>
    );
  }

  const filteredDishes = dishes.filter((d) => {
    if (dishFilter === "safe" && !d.safe_for_user) return false;
    if (dishFilter === "veg" && d.veg_type !== "veg") return false;
    if (searchTerm.trim() && !d.name.toLowerCase().includes(searchTerm.trim().toLowerCase())) {
      return false;
    }
    return true;
  });

  const remaining = Math.max(0, totalMatching - dishes.length);

  return (
    <div className="space-y-5">
      <Link
        href="/"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0F4C3A] hover:underline"
      >
        <ArrowLeft className="h-4 w-4" /> Back to restaurants
      </Link>

      {/* Restaurant Hero */}
      <section className="card overflow-hidden">
        <CuisineBanner
          cuisine={restaurant.cuisine}
          priceBand={restaurant.price_band}
          acceptingOrders={restaurant.accepting_orders}
          heightClass="h-36 sm:h-44"
        >
          <span
            className={`rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wide ${
              restaurant.accepting_orders
                ? "bg-[#15803D] text-white"
                : "bg-[#B91C1C] text-white"
            }`}
          >
            {restaurant.accepting_orders ? "Open now" : "Closed"}
          </span>
        </CuisineBanner>

        <div className="space-y-3 p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight text-[#15211C] sm:text-3xl">
                {restaurant.name}
              </h1>
              <p className="mt-0.5 text-sm text-[#58665F]">
                {restaurant.cuisine} · {restaurant.city}
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F4C3A] px-3 py-1.5 text-sm font-bold text-white">
              <Star className="h-4 w-4 fill-[#FBBF24] text-[#FBBF24]" />
              {restaurant.rating.toFixed(1)}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs font-medium text-[#58665F]">
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5 text-[#D97706]" />
              {restaurant.open_hours} IST
            </span>
            <span className="inline-flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5 text-[#0F4C3A]" />
              {restaurant.distance_km} km away
            </span>
            {personalized && (
              <span className="inline-flex items-center gap-1 text-[#0F4C3A]">
                <ShieldCheck className="h-3.5 w-3.5" />
                Checked for {activeDiet}
                {activeAllergens.length ? ` · No ${activeAllergens.join(", ")}` : ""}
              </span>
            )}
          </div>

          {/* Merchant text strictly rendered as untrusted plain data */}
          <p className="rounded-xl bg-[#F7F5F0] px-3 py-2 text-xs text-[#58665F]">
            {restaurant.untrusted_description}
          </p>

          {!restaurant.accepting_orders && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              <Ban className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                <strong>Ordering disabled:</strong>{" "}
                {restaurant.closed_reason || "This restaurant is currently closed."}
              </span>
            </div>
          )}

          {toast && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
              {toast}{" "}
              <Link href="/cart" className="font-bold underline">
                Open cart
              </Link>
            </div>
          )}
        </div>
      </section>

      {/* Menu Controls */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
          {[
            { id: "all", label: "All dishes" },
            { id: "safe", label: "Safe for me" },
            { id: "veg", label: "Veg only" },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setDishFilter(tab.id as "all" | "safe" | "veg")}
              className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                dishFilter === tab.id
                  ? "border-[#0F4C3A] bg-[#0F4C3A] text-white"
                  : "border-[#E4DFD3] bg-white text-[#15211C] hover:bg-[#E6F2ED]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#58665F]" />
          <input
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Filter loaded dishes..."
            className="w-full rounded-xl border border-[#E4DFD3] bg-white py-2 pl-8 pr-3 text-xs focus:border-[#0F4C3A] focus:outline-none"
          />
        </div>
      </div>

      {/* Menu count */}
      <div className="flex items-center justify-between text-xs text-[#58665F]">
        <span>
          Showing <strong className="text-[#15211C]">{dishes.length}</strong> of{" "}
          <strong className="text-[#15211C]">{totalMatching}</strong> dishes
        </span>
        {!user && (
          <Link href="/login" className="font-semibold text-[#0F4C3A] hover:underline">
            Log in for diet &amp; allergen checks →
          </Link>
        )}
      </div>

      {/* Dish Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {filteredDishes.map((dish) => (
          <DishCard
            key={dish.id}
            dish={dish}
            isRestaurantOpen={restaurant.accepting_orders}
            qtyInCart={cartQuantities[dish.id] ?? 0}
            onAddDish={handleAdd}
          />
        ))}
      </div>

      {hasMore ? (
        <button
          type="button"
          disabled={loadingMore}
          onClick={() => void loadPage(dishes.length, true)}
          className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl border border-[#0F4C3A]/25 bg-[#E6F2ED] px-4 py-3 text-sm font-bold text-[#0F4C3A] transition hover:bg-[#d5eae1] disabled:opacity-60"
        >
          {loadingMore ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading more dishes...
            </>
          ) : (
            <>
              <ChevronDown className="h-4 w-4" />
              Show more ({remaining} left)
            </>
          )}
        </button>
      ) : (
        totalMatching > 0 && (
          <p className="text-center text-xs text-[#58665F]">
            Showing all {dishes.length} dishes.
          </p>
        )
      )}

      {/* Sticky mobile bottom cart bar */}
      {totalCartItems > 0 && (
        <div className="fixed bottom-4 left-3 right-3 z-30 lg:hidden">
          <Link
            href="/cart"
            className="flex items-center justify-between rounded-2xl bg-[#0F4C3A] px-4 py-3 text-sm font-bold text-white shadow-xl"
          >
            <span className="inline-flex items-center gap-2">
              <ShoppingBag className="h-4 w-4 text-[#FBBF24]" />
              {totalCartItems} item{totalCartItems === 1 ? "" : "s"} · ₹{cart?.total_amount ?? 0}
            </span>
            <span>View cart →</span>
          </Link>
        </div>
      )}
    </div>
  );
}
