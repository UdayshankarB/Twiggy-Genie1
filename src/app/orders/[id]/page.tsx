"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  CheckCircle2,
  Clock,
  MapPin,
  ChefHat,
  Bike,
  PackageCheck,
  XCircle,
  ArrowLeft,
  Receipt,
} from "lucide-react";
import { formatIstDateTime } from "@/components/ChatCards";

interface TrackedOrder {
  id: string;
  restaurant_id: string;
  restaurant_name: string;
  status: string;
  total_amount: number;
  eta_minutes: number;
  distance_km: number;
  delivery_address: string;
  can_cancel: boolean;
  timestamps: {
    placed_at: string;
    accepted_at: string | null;
    preparing_at: string | null;
    out_for_delivery_at: string | null;
    delivered_at: string | null;
    cancelled_at: string | null;
  };
  items: Array<{
    dish_id: string;
    dish_name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
  }>;
}

const STEPS = [
  { key: "PLACED", label: "Order placed", tsKey: "placed_at", Icon: Receipt },
  { key: "ACCEPTED", label: "Restaurant accepted", tsKey: "accepted_at", Icon: CheckCircle2 },
  { key: "PREPARING", label: "Preparing your food", tsKey: "preparing_at", Icon: ChefHat },
  { key: "OUT_FOR_DELIVERY", label: "Out for delivery", tsKey: "out_for_delivery_at", Icon: Bike },
  { key: "DELIVERED", label: "Delivered", tsKey: "delivered_at", Icon: PackageCheck },
] as const;

export default function OrderConfirmedTrackingPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const orderId = params.id;

  const [order, setOrder] = useState<TrackedOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [liveConnected, setLiveConnected] = useState(false);
  const sseRef = useRef<EventSource | null>(null);

  const loadOrder = useCallback(async () => {
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}`, {
        cache: "no-store",
      });
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Order not found.");
        return;
      }
      setOrder(data as TrackedOrder);
    } finally {
      setLoading(false);
    }
  }, [orderId, router]);

  useEffect(() => {
    void loadOrder();
  }, [loadOrder]);

  // Live SSE tracking updates derived from timestamps on the server
  useEffect(() => {
    if (!order || order.status === "DELIVERED" || order.status === "CANCELLED") {
      sseRef.current?.close();
      setLiveConnected(false);
      return;
    }

    const es = new EventSource(`/api/orders/${encodeURIComponent(order.id)}/stream`);
    sseRef.current = es;
    es.onopen = () => setLiveConnected(true);
    es.addEventListener("status", (evt) => {
      try {
        const updated = JSON.parse((evt as MessageEvent).data) as TrackedOrder;
        setOrder(updated);
      } catch {
        // ignore parse noise
      }
    });
    es.onerror = () => setLiveConnected(false);

    return () => {
      es.close();
    };
  }, [order?.id, order?.status === "DELIVERED" || order?.status === "CANCELLED"]); // eslint-disable-line react-hooks/exhaustive-deps

  async function handleCancel() {
    if (!order) return;
    setCancelling(true);
    setError(null);
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(order.id)}/cancel`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Could not cancel order.");
        return;
      }
      setOrder(data as TrackedOrder);
    } finally {
      setCancelling(false);
    }
  }

  if (loading) {
    return (
      <div className="py-16 text-center text-sm text-[#58665F]">
        Loading order status...
      </div>
    );
  }

  if (!order) {
    return (
      <div className="card mx-auto max-w-lg space-y-3 p-8 text-center">
        <h1 className="text-lg font-bold text-[#15211C]">Order not found</h1>
        <p className="text-sm text-[#58665F]">{error}</p>
        <Link href="/orders" className="btn-primary inline-flex items-center gap-2 text-sm">
          <ArrowLeft className="h-4 w-4" /> My orders
        </Link>
      </div>
    );
  }

  const isCancelled = order.status === "CANCELLED";
  const currentStepIdx = STEPS.findIndex((s) => s.key === order.status);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/orders"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0F4C3A] hover:underline"
        >
          <ArrowLeft className="h-4 w-4" /> My orders
        </Link>
        {liveConnected && !isCancelled && order.status !== "DELIVERED" && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E6F2ED] px-3 py-1 text-xs font-semibold text-[#0F4C3A]">
            <span className="h-2 w-2 animate-pulse rounded-full bg-[#15803D]" />
            Live tracking
          </span>
        )}
      </div>

      {/* Confirmation Hero */}
      <section
        className={`rounded-3xl p-6 text-white shadow-sm sm:p-8 ${
          isCancelled
            ? "bg-gradient-to-br from-[#991B1B] to-[#7F1D1D]"
            : "bg-gradient-to-br from-[#0F4C3A] via-[#135A45] to-[#0A3629]"
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-bold uppercase tracking-wide">
              {isCancelled ? (
                <>
                  <XCircle className="h-4 w-4 text-red-200" />
                  Order cancelled
                </>
              ) : order.status === "DELIVERED" ? (
                <>
                  <PackageCheck className="h-4 w-4 text-emerald-200" />
                  Order delivered
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4 text-[#FBBF24]" />
                  Order confirmed
                </>
              )}
            </div>
            <h1 className="text-2xl font-extrabold sm:text-3xl">
              {order.restaurant_name}
            </h1>
            <p className="text-xs text-emerald-100">
              Order ID:{" "}
              <code className="rounded bg-black/20 px-1.5 py-0.5 font-mono text-white">
                {order.id}
              </code>
            </p>
          </div>

          {!isCancelled && (
            <div className="rounded-2xl bg-white/15 px-4 py-3 text-right backdrop-blur-sm">
              <div className="text-[11px] font-medium uppercase tracking-wider text-emerald-100">
                Estimated ETA
              </div>
              <div className="flex items-center justify-end gap-1 text-2xl font-extrabold text-white">
                <Clock className="h-5 w-5 text-[#FBBF24]" />
                {order.eta_minutes} min
              </div>
            </div>
          )}
        </div>
      </section>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Live 5-Step Status Timeline */}
      {!isCancelled && (
        <section className="card p-5 sm:p-6">
          <h2 className="mb-4 text-base font-bold text-[#15211C]">
            Live order status
          </h2>
          <ol className="space-y-4">
            {STEPS.map((step, idx) => {
              const reached = currentStepIdx >= idx;
              const isCurrent = currentStepIdx === idx;
              const ts = order.timestamps[step.tsKey];
              const Icon = step.Icon;
              return (
                <li key={step.key} className="flex items-start gap-3.5">
                  <div className="relative flex flex-col items-center">
                    <span
                      className={`flex h-9 w-9 items-center justify-center rounded-full border-2 transition ${
                        isCurrent
                          ? "border-[#D97706] bg-[#FEF3C7] text-[#B45309]"
                          : reached
                            ? "border-[#0F4C3A] bg-[#0F4C3A] text-white"
                            : "border-[#E4DFD3] bg-[#F7F5F0] text-[#58665F]"
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    {idx < STEPS.length - 1 && (
                      <span
                        className={`mt-1 h-5 w-0.5 ${
                          currentStepIdx > idx ? "bg-[#0F4C3A]" : "bg-[#E4DFD3]"
                        }`}
                      />
                    )}
                  </div>
                  <div className="pt-1">
                    <div
                      className={`text-sm font-bold ${
                        reached ? "text-[#15211C]" : "text-[#58665F]"
                      }`}
                    >
                      {step.label}
                    </div>
                    <div className="text-xs text-[#58665F]">
                      {ts ? formatIstDateTime(ts) : "Pending"}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {/* Items & Delivery Details */}
      <section className="card space-y-4 p-5 sm:p-6">
        <div className="flex items-start gap-2.5 text-sm text-[#58665F]">
          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#0F4C3A]" />
          <div>
            <span className="font-semibold text-[#15211C]">Delivery address: </span>
            {order.delivery_address}
          </div>
        </div>

        <ul className="divide-y divide-[#F0EDE5] rounded-2xl border border-[#E4DFD3] bg-[#F7F5F0] px-4 py-1 text-sm">
          {order.items.map((item) => (
            <li key={item.dish_id} className="flex justify-between py-2.5">
              <span className="font-medium text-[#15211C]">
                {item.dish_name} × {item.quantity}
              </span>
              <span className="font-bold text-[#15211C]">₹{item.line_total}</span>
            </li>
          ))}
        </ul>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="text-lg font-extrabold text-[#15211C]">
            Total: ₹{order.total_amount}
          </div>

          <div className="flex flex-wrap gap-2">
            {order.can_cancel && (
              <button
                type="button"
                disabled={cancelling}
                onClick={() => void handleCancel()}
                className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-xs font-bold text-red-700 hover:bg-red-100 disabled:opacity-50"
              >
                {cancelling ? "Cancelling..." : "Cancel order"}
              </button>
            )}
            <Link href="/" className="btn-secondary text-xs">
              Order again
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
