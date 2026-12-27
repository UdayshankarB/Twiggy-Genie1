"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ShoppingBag,
  Plus,
  Minus,
  Trash2,
  MapPin,
  Clock,
  ShieldCheck,
  AlertTriangle,
  Loader2,
  ArrowLeft,
  Sparkles,
} from "lucide-react";
import { useCart } from "@/components/CartProvider";
import { VegMark } from "@/components/ChatCards";

interface PreviewState {
  confirmation_id: string;
  total_amount: number;
  requires_second_confirm: boolean;
  eta_minutes: number;
  distance_km: number;
  delivery_address: string;
  expires_at: string;
}

export default function CartPage() {
  const router = useRouter();
  const {
    user,
    authChecked,
    cart,
    conversationId,
    refreshCart,
    updateQty,
    setDrawerOpen,
  } = useCart();

  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [stepTwoConfirmed, setStepTwoConfirmed] = useState(false);
  const [busyPreview, setBusyPreview] = useState(false);
  const [busyPlace, setBusyPlace] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (authChecked && !user) {
      router.push("/login");
    }
  }, [authChecked, user, router]);

  // Any cart change invalidates previous preview
  useEffect(() => {
    setPreview(null);
    setStepTwoConfirmed(false);
  }, [cart?.total_amount, cart?.item_count]);

  const handleQtyChange = useCallback(
    async (dishId: string, nextQty: number) => {
      setError(null);
      const res = await updateQty(dishId, nextQty);
      if (!res.ok) setError(res.error ?? "Could not update item.");
    },
    [updateQty]
  );

  async function requestPreview() {
    setBusyPreview(true);
    setError(null);
    try {
      const res = await fetch("/api/orders/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Could not validate your cart.");
        return;
      }
      setPreview(data as PreviewState);
      setStepTwoConfirmed(false);
    } finally {
      setBusyPreview(false);
    }
  }

  async function handleConfirmOrder() {
    setError(null);

    // Step 1: Always generate a fresh bound confirmation_id if none exists yet
    let activePreview = preview;
    if (!activePreview) {
      setBusyPreview(true);
      try {
        const res = await fetch("/api/orders/preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ conversationId }),
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data?.error?.message ?? "Could not validate your cart.");
          return;
        }
        activePreview = data as PreviewState;
        setPreview(activePreview);
        if (activePreview.requires_second_confirm) {
          // Stop here so user explicitly confirms orders above ₹2,000 a second time
          return;
        }
      } finally {
        setBusyPreview(false);
      }
    }

    // Step 2: Explicit second confirmation for orders > ₹2,000
    if (activePreview.requires_second_confirm && !stepTwoConfirmed) {
      setStepTwoConfirmed(true);
      return;
    }

    // Step 3: Place order atomically (rechecks hash, expiry, safety, open hours)
    setBusyPlace(true);
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmation_id: activePreview.confirmation_id,
          second_confirmed: activePreview.requires_second_confirm && stepTwoConfirmed,
          conversationId,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Could not place order.");
        if (
          data?.error?.code === "CONFIRMATION_EXPIRED" ||
          data?.error?.code === "CONFIRMATION_INVALIDATED"
        ) {
          setPreview(null);
          setStepTwoConfirmed(false);
        }
        return;
      }
      await refreshCart();
      router.push(`/orders/${data.id}`);
    } finally {
      setBusyPlace(false);
    }
  }

  if (!authChecked || !user) {
    return <div className="py-16 text-center text-sm text-[#58665F]">Loading checkout...</div>;
  }

  if (!cart || cart.items.length === 0) {
    return (
      <div className="mx-auto max-w-lg py-8">
        <div className="card space-y-4 p-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#E6F2ED] text-[#0F4C3A]">
            <ShoppingBag className="h-7 w-7" />
          </div>
          <h1 className="text-xl font-bold text-[#15211C]">Your cart is empty</h1>
          <p className="text-sm text-[#58665F]">
            Explore safe restaurants or ask Genie to put together a meal for you.
          </p>
          <div className="flex flex-wrap justify-center gap-2.5 pt-2">
            <Link href="/" className="btn-primary text-sm">
              Browse restaurants
            </Link>
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="btn-secondary inline-flex items-center gap-1.5 text-sm"
            >
              <Sparkles className="h-4 w-4 text-[#D97706]" />
              Ask Genie
            </button>
          </div>
        </div>
      </div>
    );
  }

  const requiresSecond =
    preview?.requires_second_confirm ?? cart.requires_second_confirm;

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Link
        href={cart.restaurant_id ? `/restaurants/${cart.restaurant_id}` : "/"}
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0F4C3A] hover:underline"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to {cart.restaurant_name || "restaurants"}
      </Link>

      <h1 className="text-2xl font-extrabold tracking-tight text-[#15211C] sm:text-3xl">
        Cart &amp; Checkout
      </h1>

      {error && (
        <div className="flex items-start gap-2 rounded-2xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        {/* Left: Items & Address */}
        <div className="space-y-4">
          <div className="card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F0EDE5] pb-3">
              <div>
                <h2 className="text-lg font-bold text-[#15211C]">
                  {cart.restaurant_name}
                </h2>
                <div className="mt-0.5 flex flex-wrap items-center gap-3 text-xs text-[#58665F]">
                  {cart.eta_minutes !== null && (
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5 text-[#D97706]" />
                      ETA ~{cart.eta_minutes} min
                    </span>
                  )}
                  {cart.distance_km !== null && <span>{cart.distance_km} km</span>}
                </div>
              </div>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase ${
                  cart.restaurant_open !== false
                    ? "bg-green-100 text-green-800"
                    : "bg-red-100 text-red-700"
                }`}
              >
                {cart.restaurant_open !== false ? "Open" : "Closed"}
              </span>
            </div>

            <div className="divide-y divide-[#F0EDE5]">
              {cart.items.map((item) => (
                <div
                  key={item.dish_id}
                  className="flex items-center justify-between gap-3 py-3.5"
                >
                  <div className="min-w-0 space-y-1">
                    <VegMark
                      vegType={item.veg_type}
                      jainFriendly={item.jain_friendly}
                    />
                    <div className="text-sm font-semibold text-[#15211C]">
                      {item.name}
                    </div>
                    <div className="text-xs text-[#58665F]">
                      ₹{item.unit_price} each
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="flex items-center rounded-xl border border-[#E4DFD3] bg-[#F7F5F0]">
                      <button
                        type="button"
                        onClick={() =>
                          void handleQtyChange(item.dish_id, item.quantity - 1)
                        }
                        className="p-2 text-[#15211C] hover:text-[#0F4C3A]"
                        aria-label={`Decrease quantity of ${item.name}`}
                      >
                        {item.quantity === 1 ? (
                          <Trash2 className="h-4 w-4 text-[#B91C1C]" />
                        ) : (
                          <Minus className="h-4 w-4" />
                        )}
                      </button>
                      <span className="w-7 text-center text-sm font-bold">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void handleQtyChange(item.dish_id, item.quantity + 1)
                        }
                        className="p-2 text-[#15211C] hover:text-[#0F4C3A]"
                        aria-label={`Increase quantity of ${item.name}`}
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                    <span className="w-16 text-right text-sm font-bold text-[#15211C]">
                      ₹{item.line_total}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="card flex items-start justify-between gap-3 p-5">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E6F2ED] text-[#0F4C3A]">
                <MapPin className="h-4 w-4" />
              </span>
              <div>
                <h3 className="text-sm font-bold text-[#15211C]">
                  Delivery address
                </h3>
                <p className="mt-0.5 text-sm text-[#58665F]">
                  {cart.delivery_address}
                </p>
                <p className="text-xs text-[#58665F]">{cart.delivery_city}</p>
              </div>
            </div>
            <Link
              href="/profile"
              className="shrink-0 text-xs font-semibold text-[#0F4C3A] hover:underline"
            >
              Change
            </Link>
          </div>
        </div>

        {/* Right: Summary + Confirm order */}
        <aside className="space-y-4">
          <div className="card sticky top-20 space-y-4 p-5">
            <h2 className="text-base font-bold text-[#15211C]">Order summary</h2>

            <div className="space-y-2 text-sm text-[#58665F]">
              <div className="flex justify-between">
                <span>Items ({cart.item_count})</span>
                <span className="font-medium text-[#15211C]">
                  ₹{cart.total_amount}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Delivery</span>
                <span className="font-semibold text-[#15803D]">Free</span>
              </div>
              <div className="flex justify-between border-t border-[#E4DFD3] pt-3 text-base font-extrabold text-[#15211C]">
                <span>Total</span>
                <span>₹{cart.total_amount}</span>
              </div>
            </div>

            <div className="flex items-start gap-2 rounded-xl bg-[#E6F2ED] p-3 text-xs text-[#0F4C3A]">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Every dish is re-checked against your diet ({user.diet}) and allergens before placing.
              </span>
            </div>

            {cart.warnings.map((w, i) => (
              <div
                key={i}
                className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900"
              >
                {w}
              </div>
            ))}

            {requiresSecond && preview && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                {stepTwoConfirmed
                  ? `Final confirmation: your total is ₹${cart.total_amount} (above ₹2,000). Press Confirm high-value order to place it.`
                  : `Order total exceeds ₹2,000. Please confirm twice before placing.`}
              </div>
            )}

            {!preview && (
              <button
                type="button"
                disabled={busyPreview || cart.restaurant_open === false}
                onClick={() => void requestPreview()}
                className="btn-secondary flex w-full items-center justify-center gap-2 text-sm"
              >
                {busyPreview ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Checking safety...
                  </>
                ) : (
                  "Validate cart preview"
                )}
              </button>
            )}

            <button
              type="button"
              disabled={busyPreview || busyPlace || cart.restaurant_open === false}
              onClick={() => void handleConfirmOrder()}
              className="btn-primary flex min-h-[46px] w-full items-center justify-center gap-2 text-sm"
            >
              {busyPreview || busyPlace ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {busyPlace ? "Placing order..." : "Checking cart..."}
                </>
              ) : preview?.requires_second_confirm && stepTwoConfirmed ? (
                `Confirm high-value order (₹${cart.total_amount})`
              ) : (
                `Confirm order · ₹${cart.total_amount}`
              )}
            </button>

            {preview && (
              <p className="text-center text-[11px] text-[#58665F]">
                Confirmation ID locked for 5 minutes. Any cart edit resets it.
              </p>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
