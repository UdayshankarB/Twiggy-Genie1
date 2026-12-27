"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import {
  Search,
  Star,
  Clock,
  MapPin,
  Sparkles,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { CITIES } from "@/lib/constants";
import { CuisineBanner } from "@/components/TwiggyLogo";
import { useCart } from "@/components/CartProvider";

const CUISINES = [
  "All",
  "South Indian",
  "North Indian",
  "Biryani",
  "Chinese",
  "Street Food",
  "Healthy",
  "Desserts",
  "Seafood",
] as const;

interface RestaurantItem {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  open_hours: string;
  is_open: boolean;
  accepting_orders: boolean;
  closed_reason?: string;
  price_band: number;
  distance_km: number;
  eta_minutes: number;
  min_safe_dish_price: number | null;
  safe_dish_count: number;
}

export default function HomePage() {
  const { user, setDrawerOpen } = useCart();
  const [city, setCity] = useState<string>("Bengaluru");
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [cuisine, setCuisine] = useState<string>("All");
  const [vegOnly, setVegOnly] = useState(false);
  const [openOnly, setOpenOnly] = useState(false);
  const [maxPrice, setMaxPrice] = useState<string>("");
  const [minRating, setMinRating] = useState<string>("");
  const [maxEta, setMaxEta] = useState<string>("");
  const [restaurants, setRestaurants] = useState<RestaurantItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [personalized, setPersonalized] = useState(false);
  const [activeDiet, setActiveDiet] = useState<string>("");
  const [activeAllergens, setActiveAllergens] = useState<string[]>([]);
  const [showFiltersMobile, setShowFiltersMobile] = useState(false);

  // Sync default city when signed-in user loads
  useEffect(() => {
    if (user?.city) {
      setCity(user.city);
    }
  }, [user?.city]);

  // Debounce search typing
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query.trim()), 250);
    return () => clearTimeout(t);
  }, [query]);

  const fetchRestaurants = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set("city", city);
      if (debouncedQuery) params.set("query", debouncedQuery);
      if (cuisine !== "All") params.set("cuisine", cuisine);
      if (vegOnly) params.set("veg", "true");
      if (openOnly) params.set("open_only", "true");
      if (maxPrice) params.set("max_price", maxPrice);
      if (minRating) params.set("min_rating", minRating);
      if (maxEta) params.set("max_eta_minutes", maxEta);
      params.set("limit", "40");

      const res = await fetch(`/api/catalog/restaurants?${params.toString()}`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = await res.json();
      setRestaurants(data.restaurants ?? []);
      setPersonalized(Boolean(data.personalized));
      setActiveDiet(data.active_diet ?? "");
      setActiveAllergens(data.active_allergens ?? []);
    } finally {
      setLoading(false);
    }
  }, [city, debouncedQuery, cuisine, vegOnly, openOnly, maxPrice, minRating, maxEta]);

  useEffect(() => {
    void fetchRestaurants();
  }, [fetchRestaurants]);

  const activeFilterCount =
    Number(vegOnly) +
    Number(openOnly) +
    Number(Boolean(maxPrice)) +
    Number(Boolean(minRating)) +
    Number(Boolean(maxEta));

  function resetFilters() {
    setQuery("");
    setCuisine("All");
    setVegOnly(false);
    setOpenOnly(false);
    setMaxPrice("");
    setMinRating("");
    setMaxEta("");
  }

  return (
    <div className="space-y-6">
      {/* Compact Brand Hero */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0F4C3A] via-[#135A45] to-[#0A3629] p-6 text-white shadow-sm sm:p-8">
        <div className="pointer-events-none absolute -right-12 -top-12 h-52 w-52 rounded-full bg-[#D97706]/20 blur-2xl" />
        <div className="pointer-events-none absolute -bottom-16 left-20 h-44 w-44 rounded-full bg-emerald-400/15 blur-2xl" />

        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-xl space-y-2.5">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold text-amber-200 backdrop-blur-sm">
              <ShieldCheck className="h-3.5 w-3.5" />
              {personalized
                ? `Filtered for ${activeDiet}${activeAllergens.length ? ` · No ${activeAllergens.join(", ")}` : ""}`
                : "Diet & allergen safety enforced in code"}
            </span>
            <h1 className="text-2xl font-extrabold tracking-tight sm:text-4xl">
              Fresh food, verified safe for your plate.
            </h1>
            <p className="text-sm text-emerald-100 sm:text-base">
              Explore kitchens across 6 Indian cities or ask Genie to build your order in seconds.
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="btn-accent inline-flex items-center gap-2 text-sm shadow-sm"
            >
              <Sparkles className="h-4 w-4" />
              Ask Genie
            </button>
            {!user && (
              <Link
                href="/signup"
                className="inline-flex items-center rounded-xl border border-white/25 bg-white/10 px-4 py-2 text-sm font-semibold text-white backdrop-blur-sm transition hover:bg-white/20"
              >
                Create free account
              </Link>
            )}
          </div>
        </div>

        {/* Search Bar + City Picker */}
        <div className="relative mt-5 flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#58665F]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search restaurants, dishes, or cuisines..."
              className="w-full rounded-2xl border-0 bg-white py-3 pl-10 pr-4 text-sm text-[#15211C] shadow-sm placeholder:text-[#58665F]/75 focus:outline-none focus:ring-2 focus:ring-[#F59E0B]"
            />
          </div>
          <div className="relative sm:w-44">
            <MapPin className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#0F4C3A]" />
            <select
              value={city}
              onChange={(e) => setCity(e.target.value)}
              aria-label="Select city"
              className="w-full rounded-2xl border-0 bg-white py-3 pl-9 pr-3 text-sm font-semibold text-[#15211C] shadow-sm focus:outline-none focus:ring-2 focus:ring-[#F59E0B]"
            >
              {CITIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* Cuisine Chips */}
      <section className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
        {CUISINES.map((c) => {
          const active = cuisine === c;
          return (
            <button
              key={c}
              type="button"
              onClick={() => setCuisine(c)}
              className={`shrink-0 rounded-full border px-4 py-2 text-xs font-semibold transition sm:text-sm ${
                active
                  ? "border-[#0F4C3A] bg-[#0F4C3A] text-white shadow-sm"
                  : "border-[#E4DFD3] bg-white text-[#15211C] hover:border-[#0F4C3A]/40 hover:bg-[#E6F2ED]"
              }`}
            >
              {c}
            </button>
          );
        })}
      </section>

      {/* Filter Bar */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-2 sm:hidden">
          <button
            type="button"
            onClick={() => setShowFiltersMobile((v) => !v)}
            className="btn-secondary inline-flex items-center gap-1.5 text-xs"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
          </button>
          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={resetFilters}
              className="text-xs font-semibold text-[#0F4C3A] hover:underline"
            >
              Reset
            </button>
          )}
        </div>

        <div
          className={`${
            showFiltersMobile ? "flex" : "hidden"
          } flex-wrap items-center gap-2 rounded-2xl border border-[#E4DFD3] bg-white p-3 sm:flex`}
        >
          <button
            type="button"
            onClick={() => setVegOnly((v) => !v)}
            className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
              vegOnly
                ? "border-green-700 bg-green-50 text-green-800"
                : "border-[#E4DFD3] bg-[#F7F5F0] text-[#15211C] hover:bg-[#E6F2ED]"
            }`}
          >
            <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-green-700" />
            Veg only
          </button>

          <button
            type="button"
            onClick={() => setOpenOnly((v) => !v)}
            className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
              openOnly
                ? "border-[#0F4C3A] bg-[#E6F2ED] text-[#0F4C3A]"
                : "border-[#E4DFD3] bg-[#F7F5F0] text-[#15211C] hover:bg-[#E6F2ED]"
            }`}
          >
            Open now
          </button>

          <select
            value={maxPrice}
            onChange={(e) => setMaxPrice(e.target.value)}
            aria-label="Maximum dish price"
            className="rounded-xl border border-[#E4DFD3] bg-[#F7F5F0] px-3 py-1.5 text-xs font-semibold text-[#15211C] focus:border-[#0F4C3A] focus:outline-none"
          >
            <option value="">Any price</option>
            <option value="200">Under ₹200</option>
            <option value="350">Under ₹350</option>
            <option value="500">Under ₹500</option>
          </select>

          <select
            value={minRating}
            onChange={(e) => setMinRating(e.target.value)}
            aria-label="Minimum rating"
            className="rounded-xl border border-[#E4DFD3] bg-[#F7F5F0] px-3 py-1.5 text-xs font-semibold text-[#15211C] focus:border-[#0F4C3A] focus:outline-none"
          >
            <option value="">Any rating</option>
            <option value="3.5">Rating 3.5+</option>
            <option value="4">Rating 4.0+</option>
            <option value="4.5">Rating 4.5+</option>
          </select>

          <select
            value={maxEta}
            onChange={(e) => setMaxEta(e.target.value)}
            aria-label="Maximum ETA"
            className="rounded-xl border border-[#E4DFD3] bg-[#F7F5F0] px-3 py-1.5 text-xs font-semibold text-[#15211C] focus:border-[#0F4C3A] focus:outline-none"
          >
            <option value="">Any ETA</option>
            <option value="25">≤ 25 min</option>
            <option value="35">≤ 35 min</option>
            <option value="45">≤ 45 min</option>
          </select>

          {(activeFilterCount > 0 || cuisine !== "All" || query) && (
            <button
              type="button"
              onClick={resetFilters}
              className="ml-auto inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-[#58665F] hover:bg-[#F0EDE5] hover:text-[#15211C]"
            >
              <X className="h-3.5 w-3.5" />
              Clear all
            </button>
          )}
        </div>
      </section>

      {/* Results Header */}
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-extrabold tracking-tight text-[#15211C] sm:text-xl">
          {cuisine === "All" ? `Kitchens in ${city}` : `${cuisine} in ${city}`}
        </h2>
        <span className="text-xs font-medium text-[#58665F]">
          {loading ? "Loading..." : `${restaurants.length} restaurants`}
        </span>
      </div>

      {/* Restaurant Cards Grid */}
      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="card overflow-hidden animate-pulse">
              <div className="h-28 bg-[#E4DFD3]" />
              <div className="space-y-2.5 p-4">
                <div className="h-4 w-2/3 rounded bg-[#E4DFD3]" />
                <div className="h-3 w-1/2 rounded bg-[#F0EDE5]" />
              </div>
            </div>
          ))}
        </div>
      ) : restaurants.length === 0 ? (
        <div className="card space-y-3 p-10 text-center">
          <p className="text-sm font-semibold text-[#15211C]">
            No restaurants match your current filters.
          </p>
          <p className="text-xs text-[#58665F]">
            Try clearing a price, rating, or ETA filter (your diet and allergen protections stay on).
          </p>
          <button
            type="button"
            onClick={resetFilters}
            className="btn-primary text-sm"
          >
            Reset filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {restaurants.map((r) => (
            <Link
              key={r.id}
              href={`/restaurants/${r.id}`}
              className="card group overflow-hidden transition duration-200 hover:-translate-y-0.5 hover:border-[#0F4C3A]/35 hover:shadow-md"
            >
              <CuisineBanner
                cuisine={r.cuisine}
                priceBand={r.price_band}
                acceptingOrders={r.accepting_orders}
              >
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide backdrop-blur-sm ${
                    r.accepting_orders
                      ? "bg-[#15803D] text-white"
                      : "bg-[#B91C1C] text-white"
                  }`}
                >
                  {r.accepting_orders ? "Open" : "Closed"}
                </span>
              </CuisineBanner>

              <div className="space-y-2.5 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-base font-bold text-[#15211C] group-hover:text-[#0F4C3A]">
                      {r.name}
                    </h3>
                    <p className="text-xs text-[#58665F]">
                      {r.cuisine} · {r.open_hours} IST
                    </p>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#0F4C3A] px-2 py-1 text-xs font-bold text-white">
                    <Star className="h-3 w-3 fill-[#FBBF24] text-[#FBBF24]" />
                    {r.rating.toFixed(1)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#F0EDE5] pt-2.5 text-xs text-[#58665F]">
                  <span className="inline-flex items-center gap-1 font-medium text-[#15211C]">
                    <Clock className="h-3.5 w-3.5 text-[#D97706]" />
                    {r.eta_minutes} min
                  </span>
                  <span>{r.distance_km} km</span>
                  {r.min_safe_dish_price != null && (
                    <span className="font-semibold text-[#0F4C3A]">
                      from ₹{r.min_safe_dish_price}
                    </span>
                  )}
                </div>

                {!r.accepting_orders && (
                  <p className="truncate text-[11px] font-medium text-[#B91C1C]">
                    {r.closed_reason || "Currently closed"}
                  </p>
                )}
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
