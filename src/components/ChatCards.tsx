"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Star,
  Clock,
  Flame,
  Plus,
  Loader2,
  AlertCircle,
  Ban,
  Check,
  UtensilsCrossed,
  MapPin,
  CheckCircle2,
  ChevronDown,
  Receipt,
  History,
} from "lucide-react";

export interface RestaurantCardData {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  open_hours: string;
  is_open: boolean;
  accepting_orders: boolean;
  closed_reason?: string;
  distance_km: number;
  eta_minutes: number;
  min_safe_dish_price?: number | null;
  safe_dish_count?: number;
  matching_dish_count?: number;
  has_more_dishes?: boolean;
}

export interface SearchRestaurantsCardPayload {
  user_city: string;
  active_diet: string;
  active_allergens: string[];
  count: number;
  restaurants: RestaurantCardData[];
  alternatives_note?: string;
}

export interface MenuDishCardData {
  id: string;
  restaurant_id: string;
  restaurant_name?: string;
  restaurant_cuisine?: string;
  accepting_orders?: boolean;
  closed_reason?: string;
  name: string;
  veg_type: string; // "veg" | "egg" | "nonveg"
  jain_friendly: boolean;
  spice_level: number; // 0..5
  allergens: string[];
  price: number;
  prep_minutes: number;
  eta_minutes: number;
  rating: number;
  safe_for_user: boolean;
  unsafe_reason?: string;
}

export interface GetMenuCardPayload {
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    rating: number;
    open_hours: string;
    is_open: boolean;
    accepting_orders: boolean;
    closed_reason?: string;
    distance_km: number;
  };
  active_diet: string;
  active_allergens: string[];
  total_dishes: number;
  total_matching?: number;
  safe_dish_count: number;
  offset?: number;
  limit?: number;
  has_more?: boolean;
  next_offset?: number | null;
  dishes: MenuDishCardData[];
}

export interface PreviewOrderCardPayload {
  confirmation_id: string;
  restaurant_id: string;
  restaurant_name: string;
  items: Array<{
    dish_id: string;
    name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
  }>;
  total_amount: number;
  budget_limit: number | null;
  within_budget: boolean;
  requires_second_confirm: boolean;
  distance_km: number;
  eta_minutes: number;
  delivery_address: string;
  delivery_city: string;
  expires_at: string;
}

export interface OrderRecordCardPayload {
  id: string;
  restaurant_id: string;
  restaurant_name: string;
  status: string;
  total_amount: number;
  eta_minutes: number;
  distance_km: number;
  delivery_address: string;
  can_cancel?: boolean;
  timestamps: {
    placed_at: string;
  };
  items: Array<{
    dish_id: string;
    dish_name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
  }>;
}

/**
 * Formats an ISO timestamp in Indian Standard Time (IST) for clear English display.
 */
export function formatIstDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date) + " IST";
}

/**
 * Standard Indian FSSAI-style square-with-dot dietary mark.
 */
export function VegMark({
  vegType,
  jainFriendly,
  muted,
}: {
  vegType: string;
  jainFriendly?: boolean;
  muted?: boolean;
}) {
  const isVeg = vegType === "veg";
  const isEgg = vegType === "egg";
  const borderCls = muted
    ? "border-stone-400"
    : isVeg
      ? "border-green-700"
      : isEgg
        ? "border-amber-600"
        : "border-red-700";
  const dotCls = muted
    ? "bg-stone-400"
    : isVeg
      ? "bg-green-700"
      : isEgg
        ? "bg-amber-600"
        : "bg-red-700";
  const label = isVeg ? "Veg" : isEgg ? "Egg" : "Non-veg";

  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] border-2 ${borderCls}`}
        title={label}
        aria-label={label}
      >
        <span className={`h-2 w-2 rounded-full ${dotCls}`} />
      </span>
      <span
        className={`text-[11px] font-medium ${
          muted ? "text-stone-400" : "text-stone-600"
        }`}
      >
        {label}
      </span>
      {jainFriendly && (
        <span
          className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
            muted
              ? "bg-stone-200 text-stone-500"
              : "border border-emerald-200 bg-emerald-50 text-emerald-700"
          }`}
        >
          Jain
        </span>
      )}
    </span>
  );
}

const SPICE_LABELS = ["No spice", "Mild", "Light", "Medium", "Spicy", "Fiery"];

export function SpiceIndicator({
  level,
  muted,
}: {
  level: number;
  muted?: boolean;
}) {
  const clamped = Math.max(0, Math.min(5, Math.round(level)));
  const label = SPICE_LABELS[clamped] ?? `${clamped}/5`;

  return (
    <span
      className={`inline-flex items-center gap-0.5 text-[11px] ${
        muted ? "text-stone-400" : "text-stone-600"
      }`}
      title={`Spice level: ${clamped}/5 (${label})`}
    >
      {clamped === 0 ? (
        <span className="text-[11px]">{label}</span>
      ) : (
        <>
          {Array.from({ length: clamped }).map((_, i) => (
            <Flame
              key={i}
              className={`h-3 w-3 ${
                muted
                  ? "text-stone-400"
                  : clamped >= 4
                    ? "fill-red-500 text-red-500"
                    : "fill-orange-500 text-orange-500"
              }`}
            />
          ))}
          <span className="ml-0.5">
            {label} ({clamped}/5)
          </span>
        </>
      )}
    </span>
  );
}

export function DishCard({
  dish,
  isRestaurantOpen,
  qtyInCart,
  onAddDish,
}: {
  dish: MenuDishCardData;
  isRestaurantOpen: boolean;
  qtyInCart: number;
  onAddDish: (dishId: string) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [busy, setBusy] = useState(false);
  const [justAdded, setJustAdded] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const unsafe = !dish.safe_for_user;

  async function handleClick() {
    setBusy(true);
    setErrMsg(null);
    try {
      const res = await onAddDish(dish.id);
      if (res.ok) {
        setJustAdded(true);
        setTimeout(() => setJustAdded(false), 1200);
      } else {
        setErrMsg(res.error ?? "Could not add this dish.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      data-dish-id={dish.id}
      data-safe={unsafe ? "false" : "true"}
      className={`flex flex-col justify-between rounded-xl border p-3 transition ${
        unsafe
          ? "border-stone-200 bg-stone-100 text-stone-400 opacity-75"
          : !isRestaurantOpen
            ? "border-stone-200 bg-stone-50/70 text-stone-600"
            : "border-stone-200 bg-white hover:border-orange-200"
      }`}
    >
      <div className="space-y-1.5">
        <div className="flex items-start justify-between gap-2">
          <VegMark
            vegType={dish.veg_type}
            jainFriendly={dish.jain_friendly}
            muted={unsafe}
          />
          <span
            className={`shrink-0 text-sm font-bold ${
              unsafe ? "text-stone-400 line-through" : "text-stone-900"
            }`}
          >
            ₹{dish.price}
          </span>
        </div>

        <h4
          className={`text-sm font-semibold leading-snug ${
            unsafe ? "text-stone-500" : "text-stone-900"
          }`}
        >
          {dish.name}
        </h4>

        {dish.restaurant_name && (
          <p className="text-[11px] font-medium text-stone-500">
            {dish.restaurant_name}
            {dish.restaurant_cuisine ? ` · ${dish.restaurant_cuisine}` : ""}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <SpiceIndicator level={dish.spice_level} muted={unsafe} />
          <span
            className={`inline-flex items-center gap-1 text-[11px] ${
              unsafe ? "text-stone-400" : "text-stone-500"
            }`}
          >
            <Clock className="h-3 w-3" />
            {dish.prep_minutes} min prep
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1 pt-0.5">
          {dish.allergens.length > 0 ? (
            <>
              <span
                className={`text-[10px] font-medium ${
                  unsafe ? "text-stone-400" : "text-stone-500"
                }`}
              >
                Allergens:
              </span>
              {dish.allergens.map((a) => (
                <span
                  key={a}
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                    unsafe
                      ? "bg-stone-200 text-stone-500"
                      : "border border-amber-200 bg-amber-50 text-amber-800"
                  }`}
                >
                  {a.replace("_", " ")}
                </span>
              ))}
            </>
          ) : (
            <span className="text-[10px] text-stone-400">
              No listed allergens
            </span>
          )}
        </div>

        {unsafe && (
          <div className="mt-1 flex items-start gap-1.5 rounded-lg border border-stone-200 bg-stone-200/60 px-2 py-1.5 text-[11px] font-medium text-stone-600">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-stone-500" />
            <span>
              {dish.unsafe_reason || "Restricted by your diet or allergens."}
            </span>
          </div>
        )}

        {errMsg && (
          <div className="mt-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-[11px] text-red-700">
            {errMsg}
          </div>
        )}
      </div>

      {/* NO Add button for unsafe dishes; disabled when restaurant is closed */}
      {!unsafe && (
        <div className="mt-3">
          {!isRestaurantOpen ? (
            <button
              type="button"
              disabled
              className="flex min-h-[38px] w-full cursor-not-allowed items-center justify-center rounded-lg border border-stone-200 bg-stone-200 px-3 py-1.5 text-xs font-semibold text-stone-500"
            >
              Closed
            </button>
          ) : (
                    <button
              type="button"
              disabled={busy}
              onClick={() => void handleClick()}
              className={`flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition disabled:opacity-60 ${
                justAdded
                  ? "bg-[#15803D] text-white"
                  : "bg-[#0F4C3A] text-white hover:bg-[#0A3629]"
              }`}
            >
              {busy ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Adding...
                </>
              ) : justAdded ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  Added{qtyInCart > 0 ? ` (${qtyInCart})` : ""}
                </>
              ) : (
                <>
                  <Plus className="h-3.5 w-3.5" />
                  {qtyInCart > 0 ? `Add (${qtyInCart} in cart)` : "Add"}
                </>
              )}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function RestaurantCardGrid({
  data,
  onViewMenu,
  onLoadAllDishes,
  disabled,
}: {
  data: SearchRestaurantsCardPayload;
  onViewMenu: (restaurant: RestaurantCardData) => void;
  onLoadAllDishes?: () => void;
  disabled?: boolean;
}) {
  if (!data.restaurants || data.restaurants.length === 0) {
    return (
      <div className="w-full rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
        {data.alternatives_note || "No restaurants matched your filters safely."}
      </div>
    );
  }

  return (
    <div className="w-full space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-stone-500">
        <span>
          {data.count} restaurant{data.count === 1 ? "" : "s"} in {data.user_city}
        </span>
        <span>
          Diet: <strong className="text-stone-700">{data.active_diet}</strong>
          {data.active_allergens.length > 0 && (
            <>
              {" · "}No{" "}
              <strong className="text-stone-700">
                {data.active_allergens.join(", ")}
              </strong>
            </>
          )}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {data.restaurants.map((r) => {
          const isOpen = r.accepting_orders;
          return (
            <div
              key={r.id}
              className={`flex flex-col justify-between rounded-xl border p-3 transition ${
                isOpen
                  ? "border-stone-200 bg-white shadow-xs hover:border-orange-200"
                  : "border-stone-200 bg-stone-100/80 text-stone-500"
              }`}
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3
                      className={`truncate text-sm font-bold ${
                        isOpen ? "text-stone-900" : "text-stone-600"
                      }`}
                    >
                      {r.name}
                    </h3>
                    <p className="text-xs text-stone-500">{r.cuisine}</p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                      isOpen
                        ? "bg-green-100 text-green-800"
                        : "bg-red-100 text-red-700"
                    }`}
                  >
                    {isOpen ? "Open" : "Closed"}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-600">
                  <span className="inline-flex items-center gap-1 font-medium">
                    <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
                    {r.rating.toFixed(1)}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5 text-stone-400" />
                    {r.eta_minutes} min
                  </span>
                  <span className="inline-flex items-center gap-1 text-stone-500">
                    <MapPin className="h-3 w-3" />
                    {r.distance_km} km
                  </span>
                </div>

                {!isOpen && (
                  <p className="text-[11px] text-red-700">
                    {r.closed_reason || "Currently closed — ordering disabled."}
                  </p>
                )}

                {isOpen && r.min_safe_dish_price != null && (
                  <p className="text-[11px] text-stone-500">
                    {r.safe_dish_count ?? 0} safe dishes · from ₹
                    {r.min_safe_dish_price}
                  </p>
                )}
              </div>

              <button
                type="button"
                disabled={disabled}
                onClick={() => onViewMenu(r)}
                className="mt-3 flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#0F4C3A]/20 bg-[#E6F2ED] px-3 py-1.5 text-xs font-semibold text-[#0F4C3A] transition hover:bg-[#d5eae1] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <UtensilsCrossed className="h-3.5 w-3.5" />
                View menu
              </button>
            </div>
          );
        })}
      </div>

      {onLoadAllDishes && (
        <button
          type="button"
          onClick={onLoadAllDishes}
          className="flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-semibold text-stone-700 transition hover:bg-stone-50"
        >
          <ChevronDown className="h-3.5 w-3.5" />
          Show matching dishes (10 at a time)
        </button>
      )}
    </div>
  );
}

export function MenuCardPanel({
  data,
  dishes,
  totalMatching,
  hasMore,
  loadingMore,
  onLoadMore,
  cartQuantities,
  onAddDish,
}: {
  data: GetMenuCardPayload;
  dishes: MenuDishCardData[];
  totalMatching: number;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  cartQuantities: Record<string, number>;
  onAddDish: (dishId: string) => Promise<{ ok: boolean; error?: string }>;
}) {
  const { restaurant } = data;
  const isOpen = restaurant.accepting_orders;
  const remaining = Math.max(0, totalMatching - dishes.length);

  return (
    <div className="w-full space-y-2.5 rounded-xl border border-stone-200 bg-white p-3 shadow-xs">
      {/* Restaurant header */}
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-stone-100 pb-2.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold text-stone-900">
              {restaurant.name}
            </h3>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                isOpen
                  ? "bg-green-100 text-green-800"
                  : "bg-red-100 text-red-700"
              }`}
            >
              {isOpen ? "Open" : "Closed"}
            </span>
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-stone-500">
            <span>{restaurant.cuisine}</span>
            <span className="inline-flex items-center gap-0.5 font-medium text-stone-700">
              <Star className="h-3 w-3 fill-amber-400 text-amber-500" />
              {restaurant.rating.toFixed(1)}
            </span>
            <span>{restaurant.open_hours} IST</span>
            <span>{restaurant.distance_km} km</span>
          </div>
        </div>
        <div className="text-right text-[11px] text-stone-500">
          Showing <strong className="text-stone-800">{dishes.length}</strong> of{" "}
          <strong className="text-stone-800">{totalMatching}</strong> dishes
        </div>
      </div>

      {!isOpen && (
        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
          <Ban className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            <strong>Ordering disabled:</strong>{" "}
            {restaurant.closed_reason || "This restaurant is currently closed."}
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {dishes.map((dish) => (
          <DishCard
            key={dish.id}
            dish={dish}
            isRestaurantOpen={isOpen}
            qtyInCart={cartQuantities[dish.id] ?? 0}
            onAddDish={onAddDish}
          />
        ))}
      </div>

      {hasMore ? (
        <button
          type="button"
          disabled={loadingMore}
          onClick={onLoadMore}
          className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#0F4C3A]/25 bg-[#E6F2ED] px-3 py-2 text-xs font-semibold text-[#0F4C3A] transition hover:bg-[#d5eae1] disabled:opacity-60"
        >
          {loadingMore ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Loading more dishes...
            </>
          ) : (
            <>
              <ChevronDown className="h-3.5 w-3.5" />
              Show more ({remaining} left)
            </>
          )}
        </button>
      ) : (
        totalMatching > 0 && (
          <p className="text-center text-[11px] text-stone-400">
            Showing all {dishes.length} dishes.
          </p>
        )
      )}
    </div>
  );
}

export function MatchingDishesPanel({
  title,
  dishes,
  totalCount,
  hasMore,
  loadingMore,
  onLoadMore,
  cartQuantities,
  onAddDish,
}: {
  title: string;
  dishes: MenuDishCardData[];
  totalCount: number;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  cartQuantities: Record<string, number>;
  onAddDish: (dishId: string) => Promise<{ ok: boolean; error?: string }>;
}) {
  const remaining = Math.max(0, totalCount - dishes.length);

  return (
    <div className="w-full space-y-2.5 rounded-xl border border-stone-200 bg-white p-3 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-2">
        <h3 className="text-sm font-bold text-stone-900">{title}</h3>
        <span className="text-[11px] text-stone-500">
          Showing <strong className="text-stone-800">{dishes.length}</strong> of{" "}
          <strong className="text-stone-800">{totalCount}</strong>
        </span>
      </div>

      {dishes.length === 0 ? (
        <p className="py-3 text-center text-xs text-stone-500">
          No matching safe dishes found.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {dishes.map((dish) => (
            <DishCard
              key={dish.id}
              dish={dish}
              isRestaurantOpen={dish.accepting_orders !== false}
              qtyInCart={cartQuantities[dish.id] ?? 0}
              onAddDish={onAddDish}
            />
          ))}
        </div>
      )}

      {hasMore ? (
        <button
          type="button"
          disabled={loadingMore}
          onClick={onLoadMore}
          className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#0F4C3A]/25 bg-[#E6F2ED] px-3 py-2 text-xs font-semibold text-[#0F4C3A] transition hover:bg-[#d5eae1] disabled:opacity-60"
        >
          {loadingMore ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Loading more dishes...
            </>
          ) : (
            <>
              <ChevronDown className="h-3.5 w-3.5" />
              Show more ({remaining} left)
            </>
          )}
        </button>
      ) : (
        totalCount > 0 && (
          <p className="text-center text-[11px] text-stone-400">
            Showing all {dishes.length} matching dishes.
          </p>
        )
      )}
    </div>
  );
}

export function OrderPreviewCard({
  preview,
  alreadyConfirmed,
  onConfirm,
}: {
  preview: PreviewOrderCardPayload;
  alreadyConfirmed?: boolean;
  onConfirm: (
    confirmationId: string,
    secondConfirmed: boolean
  ) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [stepTwoReady, setStepTwoReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(Boolean(alreadyConfirmed));

  async function handleConfirmClick() {
    if (preview.requires_second_confirm && !stepTwoReady) {
      setStepTwoReady(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await onConfirm(
        preview.confirmation_id,
        preview.requires_second_confirm && stepTwoReady
      );
      if (res.ok) {
        setDone(true);
      } else {
        setError(res.error ?? "Order could not be confirmed.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="w-full space-y-2.5 rounded-xl border border-orange-200 bg-orange-50/50 p-3.5 text-xs">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5 font-bold text-stone-900">
          <Receipt className="h-4 w-4 text-orange-600" />
          Order Preview
        </div>
        <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-stone-600 border border-orange-200">
          ETA ~{preview.eta_minutes} min
        </span>
      </div>

      <div className="font-semibold text-stone-800">{preview.restaurant_name}</div>

      <ul className="divide-y divide-orange-100 rounded-lg border border-orange-100 bg-white px-2.5 py-1">
        {preview.items.map((item) => (
          <li key={item.dish_id} className="flex justify-between py-1.5">
            <span>
              {item.name} × {item.quantity}
            </span>
            <span className="font-semibold">₹{item.line_total}</span>
          </li>
        ))}
      </ul>

      <div className="flex items-center justify-between text-sm font-bold text-stone-900">
        <span>Total</span>
        <span>₹{preview.total_amount}</span>
      </div>

      <p className="text-[11px] text-stone-600">
        Deliver to: {preview.delivery_address}
      </p>

      {preview.requires_second_confirm && !done && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-[11px] text-amber-900">
          {stepTwoReady
            ? `Second confirmation required: total is ₹${preview.total_amount} (above ₹2,000). Press the button below or reply "yes" again to place this high-value order.`
            : `This order is above ₹2,000. Two explicit confirmations are required before placing it.`}
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-2 text-[11px] text-red-700">
          {error}
        </div>
      )}

      {done ? (
        <div className="inline-flex items-center gap-1.5 font-semibold text-green-700">
          <CheckCircle2 className="h-4 w-4" /> Confirmed
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleConfirmClick()}
            className="flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-green-700 px-4 py-2 text-xs font-bold text-white transition hover:bg-green-800 disabled:opacity-60"
          >
            {busy ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Confirming...
              </>
            ) : stepTwoReady ? (
              `Confirm high-value order (₹${preview.total_amount})`
            ) : (
              "Confirm"
            )}
          </button>
          <span className="text-[11px] text-stone-500">
            or reply &quot;yes&quot; in chat
          </span>
        </div>
      )}
    </div>
  );
}

export function OrderConfirmedCard({
  order,
}: {
  order: OrderRecordCardPayload;
}) {
  return (
    <div
      data-testid="order-confirmed-card"
      className="w-full space-y-2.5 rounded-xl border border-green-300 bg-green-50 p-3.5 text-xs"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5 text-sm font-bold text-green-900">
          <CheckCircle2 className="h-5 w-5 text-green-700" />
          Order confirmed
        </div>
        <span className="rounded-full bg-green-700 px-2.5 py-0.5 text-[10px] font-bold uppercase text-white">
          {order.status}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-1 text-stone-700 sm:grid-cols-2">
        <div>
          <span className="text-stone-500">Order ID: </span>
          <code className="break-all font-mono font-semibold text-stone-900">
            {order.id}
          </code>
        </div>
        <div>
          <span className="text-stone-500">Restaurant: </span>
          <strong className="text-stone-900">{order.restaurant_name}</strong>
        </div>
        <div>
          <span className="text-stone-500">ETA: </span>
          <strong className="text-stone-900">~{order.eta_minutes} min</strong>
        </div>
        <div>
          <span className="text-stone-500">Total: </span>
          <strong className="text-stone-900">₹{order.total_amount}</strong>
        </div>
      </div>

      <ul className="divide-y divide-green-100 rounded-lg border border-green-200 bg-white px-2.5 py-1">
        {order.items.map((item) => (
          <li key={item.dish_id} className="flex justify-between py-1.5">
            <span>
              {item.dish_name} × {item.quantity}
            </span>
            <span className="font-semibold">₹{item.line_total}</span>
          </li>
        ))}
      </ul>

      <div className="flex justify-end">
        <Link
          href={`/orders/${order.id}`}
          className="text-[11px] font-bold text-[#0F4C3A] hover:underline"
        >
          Track live status →
        </Link>
      </div>
    </div>
  );
}

export function OrderHistoryCard({
  orders,
}: {
  orders: OrderRecordCardPayload[];
}) {
  return (
    <div className="w-full space-y-2.5 rounded-xl border border-stone-200 bg-white p-3.5 text-xs">
      <div className="flex items-center justify-between gap-2 border-b border-stone-100 pb-2">
        <h3 className="flex items-center gap-1.5 text-sm font-bold text-stone-900">
          <History className="h-4 w-4 text-orange-600" />
          Order history
        </h3>
        <Link
          href="/orders"
          className="text-[11px] font-semibold text-orange-700 hover:underline"
        >
          Open My orders →
        </Link>
      </div>

      {orders.length === 0 ? (
        <p className="py-3 text-center text-stone-500">
          You have not placed any orders yet.
        </p>
      ) : (
        <div className="space-y-2">
          {orders.map((order) => (
            <div
              key={order.id}
              className="space-y-1.5 rounded-lg border border-stone-200 bg-stone-50 p-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate font-bold text-stone-900">
                    {order.restaurant_name}
                  </div>
                  <div className="text-[11px] text-stone-500">
                    {formatIstDateTime(order.timestamps.placed_at)}
                  </div>
                </div>
                <span className="shrink-0 rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-bold uppercase text-orange-800">
                  {order.status}
                </span>
              </div>

              <div className="text-stone-700">
                {order.items
                  .map((i) => `${i.dish_name} × ${i.quantity}`)
                  .join(", ")}
              </div>

              <div className="flex items-center justify-between text-[11px] font-semibold text-stone-900">
                <span>Total: ₹{order.total_amount}</span>
                <span className="font-normal text-stone-500">
                  ETA ~{order.eta_minutes} min
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
