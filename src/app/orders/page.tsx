"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  RefreshCw,
  ClipboardList,
  Clock,
  ArrowRight,
  Sparkles,
} from "lucide-react";
import {
  formatIstDateTime,
  type OrderRecordCardPayload,
} from "@/components/ChatCards";
import { useCart } from "@/components/CartProvider";

const STATUS_STYLES: Record<string, string> = {
  PLACED: "bg-[#E6F2ED] text-[#0F4C3A]",
  ACCEPTED: "bg-indigo-100 text-indigo-800",
  PREPARING: "bg-[#FEF3C7] text-[#B45309]",
  OUT_FOR_DELIVERY: "bg-sky-100 text-sky-800",
  DELIVERED: "bg-[#15803D] text-white",
  CANCELLED: "bg-red-100 text-red-700",
};

export default function OrdersPage() {
  const router = useRouter();
  const { setDrawerOpen } = useCart();
  const [orders, setOrders] = useState<OrderRecordCardPayload[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/orders?limit=50", { cache: "no-store" });
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error?.message ?? "Failed to load your orders.");
        return;
      }
      const data = await res.json();
      setOrders(data.orders ?? []);
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  async function handleCancel(orderId: string) {
    setCancellingId(orderId);
    setError(null);
    try {
      const res = await fetch(`/api/orders/${orderId}/cancel`, {
        method: "POST",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error?.message ?? "Could not cancel order.");
        return;
      }
      await loadOrders();
    } finally {
      setCancellingId(null);
    }
  }

  if (loading) {
    return (
      <div className="py-16 text-center text-sm text-[#58665F]">
        Loading your orders...
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight text-[#15211C] sm:text-3xl">
            <ClipboardList className="h-6 w-6 text-[#0F4C3A]" />
            My orders
          </h1>
          <p className="text-sm text-[#58665F]">
            Your order history, newest first. Only you can see these orders.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadOrders()}
            className="btn-secondary inline-flex items-center gap-1.5 text-sm"
          >
            <RefreshCw className="h-4 w-4" /> Refresh
          </button>
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="btn-primary inline-flex items-center gap-1.5 text-sm"
          >
            <Sparkles className="h-4 w-4 text-[#FBBF24]" /> Ask Genie
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700">
          {error}
        </div>
      )}

      {orders.length === 0 ? (
        <div className="card space-y-3 p-10 text-center">
          <p className="text-sm text-[#58665F]">
            You have not placed any orders yet.
          </p>
          <Link href="/" className="btn-primary inline-flex items-center gap-2 text-sm">
            Explore restaurants
          </Link>
        </div>
      ) : (
        <div className="space-y-3.5">
          {orders.map((order) => (
            <div key={order.id} className="card space-y-3 p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-[#15211C]">
                    {order.restaurant_name}
                  </h2>
                  <p className="text-xs text-[#58665F]">
                    {formatIstDateTime(order.timestamps.placed_at)}
                  </p>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide ${
                    STATUS_STYLES[order.status] ?? "bg-stone-100 text-stone-700"
                  }`}
                >
                  {order.status}
                </span>
              </div>

              <ul className="divide-y divide-[#F0EDE5] rounded-xl border border-[#E4DFD3] bg-[#F7F5F0] px-3 py-1 text-sm">
                {order.items.map((item) => (
                  <li
                    key={item.dish_id}
                    className="flex items-center justify-between py-1.5"
                  >
                    <span className="text-[#15211C]">
                      {item.dish_name} × {item.quantity}
                    </span>
                    <span className="font-semibold text-[#15211C]">
                      ₹{item.line_total}
                    </span>
                  </li>
                ))}
              </ul>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs text-[#58665F]">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span className="text-sm font-extrabold text-[#15211C]">
                    ₹{order.total_amount}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5 text-[#D97706]" />
                    ETA ~{order.eta_minutes} min
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {order.can_cancel && (
                    <button
                      type="button"
                      disabled={cancellingId === order.id}
                      onClick={() => void handleCancel(order.id)}
                      className="rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                    >
                      {cancellingId === order.id ? "Cancelling..." : "Cancel"}
                    </button>
                  )}
                  <Link
                    href={`/orders/${order.id}`}
                    className="inline-flex items-center gap-1 rounded-xl bg-[#E6F2ED] px-3 py-1.5 text-xs font-bold text-[#0F4C3A] transition hover:bg-[#d5eae1]"
                  >
                    Track order <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
