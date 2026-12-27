"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useChat } from "ai/react";
import {
  Sparkles,
  X,
  Send,
  Maximize2,
  AlertTriangle,
  ShoppingBag,
  LogIn,
} from "lucide-react";
import { useCart } from "./CartProvider";
import {
  RestaurantCardGrid,
  MenuCardPanel,
  OrderPreviewCard,
  OrderConfirmedCard,
  OrderHistoryCard,
  type SearchRestaurantsCardPayload,
  type GetMenuCardPayload,
  type MenuDishCardData,
  type RestaurantCardData,
  type PreviewOrderCardPayload,
  type OrderRecordCardPayload,
} from "./ChatCards";

interface PaginatedMenuState {
  extraDishes: MenuDishCardData[];
  totalMatching: number;
  hasMore: boolean;
  loadingMore: boolean;
}

type DrawerLocalEntryInput =
  | { kind: "user"; text: string }
  | { kind: "assistant"; text: string }
  | { kind: "confirmed"; order: OrderRecordCardPayload }
  | { kind: "history"; orders: OrderRecordCardPayload[] };

type DrawerLocalEntry = DrawerLocalEntryInput & { id: string };

function isSearchPayload(v: unknown): v is SearchRestaurantsCardPayload {
  return Boolean(v) && typeof v === "object" && Array.isArray((v as SearchRestaurantsCardPayload).restaurants);
}
function isMenuPayload(v: unknown): v is GetMenuCardPayload {
  return Boolean(v) && typeof v === "object" && Boolean((v as GetMenuCardPayload).restaurant) && Array.isArray((v as GetMenuCardPayload).dishes);
}
function isPreviewPayload(v: unknown): v is PreviewOrderCardPayload {
  return Boolean(v) && typeof v === "object" && typeof (v as PreviewOrderCardPayload).confirmation_id === "string";
}
function isOrderPayload(v: unknown): v is OrderRecordCardPayload {
  return Boolean(v) && typeof v === "object" && typeof (v as OrderRecordCardPayload).id === "string" && Array.isArray((v as OrderRecordCardPayload).items);
}
function isHistoryPayload(v: unknown): v is { orders: OrderRecordCardPayload[] } {
  return Boolean(v) && typeof v === "object" && Array.isArray((v as { orders?: unknown }).orders);
}

function isShowMore(text: string): boolean {
  const c = text.trim().toLowerCase().replace(/[.!,?]+/g, "").trim();
  return /^(show more|load more|more|more dishes|next 10|show more dishes)$/.test(c);
}

function isHistoryAsk(text: string): boolean {
  const c = text.trim().toLowerCase().replace(/[.!,?]+/g, "").trim();
  return /\b(order history|my orders|past orders|previous orders)\b/.test(c);
}

/**
 * Floating Genie chat button + slide-over drawer rendered on every page
 * (except /chat itself). Shares the exact same `CartContext` as Home,
 * Restaurant, and Cart pages so every cart action stays instantly in sync.
 */
export function GenieDrawer() {
  const pathname = usePathname();
  const router = useRouter();
  const {
    user,
    cart,
    cartQuantities,
    totalCartItems,
    conversationId,
    setConversationId,
    drawerOpen,
    setDrawerOpen,
    addDish,
    refreshCart,
  } = useCart();

  const [chatError, setChatError] = useState<string | null>(null);
  const [menuPages, setMenuPages] = useState<Record<string, PaginatedMenuState>>({});
  const [confirmedIds, setConfirmedIds] = useState<Record<string, boolean>>({});
  const [localEntries, setLocalEntries] = useState<DrawerLocalEntry[]>([]);
  const endRef = useRef<HTMLDivElement | null>(null);

  const {
    messages,
    input,
    setInput,
    handleInputChange,
    handleSubmit,
    isLoading,
    append,
  } = useChat({
    api: "/api/chat",
    body: { conversationId },
    onResponse(res) {
      const convId = res.headers.get("x-conversation-id");
      if (convId && convId !== conversationId) setConversationId(convId);
      if (!res.ok) {
        res
          .clone()
          .json()
          .then((d) => setChatError(d?.error?.message ?? "Genie could not reply."))
          .catch(() => setChatError("Request failed."));
      } else {
        setChatError(null);
      }
    },
    onError(err) {
      setChatError(err?.message || "Genie encountered an error.");
    },
    onFinish() {
      void refreshCart();
    },
  });

  useEffect(() => {
    if (drawerOpen) {
      endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [drawerOpen, messages.length, localEntries.length, isLoading]);

  // Don't double-render floating button on the full /chat page
  if (pathname.startsWith("/chat")) return null;

  const pushLocal = (entry: DrawerLocalEntryInput) => {
    setLocalEntries((prev) => [
      ...prev,
      { ...entry, id: `dl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}` },
    ]);
  };

  async function loadMoreMenu(traceKey: string, payload: GetMenuCardPayload) {
    const existing = menuPages[traceKey];
    const offset = payload.dishes.length + (existing?.extraDishes.length ?? 0);
    const total = existing?.totalMatching ?? payload.total_matching ?? payload.total_dishes;

    setMenuPages((prev) => ({
      ...prev,
      [traceKey]: {
        extraDishes: existing?.extraDishes ?? [],
        totalMatching: total,
        hasMore: existing?.hasMore ?? Boolean(payload.has_more),
        loadingMore: true,
      },
    }));

    const params = new URLSearchParams({
      include_unsafe: "true",
      offset: String(offset),
      limit: "10",
    });
    if (conversationId) params.set("conversationId", conversationId);

    const res = await fetch(
      `/api/restaurants/${encodeURIComponent(payload.restaurant.id)}/menu?${params.toString()}`
    );
    if (!res.ok) {
      setMenuPages((prev) => ({
        ...prev,
        [traceKey]: { ...prev[traceKey], loadingMore: false },
      }));
      return null;
    }
    const next = (await res.json()) as GetMenuCardPayload;
    const prevExtra = existing?.extraDishes ?? [];
    const seen = new Set([...payload.dishes.map((d) => d.id), ...prevExtra.map((d) => d.id)]);
    const appended = next.dishes.filter((d) => !seen.has(d.id));
    const merged = [...prevExtra, ...appended];
    setMenuPages((prev) => ({
      ...prev,
      [traceKey]: {
        extraDishes: merged,
        totalMatching: next.total_matching ?? total,
        hasMore: Boolean(next.has_more),
        loadingMore: false,
      },
    }));
    return { loaded: appended.length, shown: payload.dishes.length + merged.length, total: next.total_matching ?? total };
  }

  async function handleConfirmOrder(
    confirmationId: string,
    secondConfirmed: boolean
  ): Promise<{ ok: boolean; error?: string }> {
    const res = await fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        confirmation_id: confirmationId,
        second_confirmed: secondConfirmed,
        conversationId,
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      return { ok: false, error: data?.error?.message ?? "Could not confirm order." };
    }
    setConfirmedIds((prev) => ({ ...prev, [confirmationId]: true }));
    pushLocal({ kind: "confirmed", order: data as OrderRecordCardPayload });
    await refreshCart();
    return { ok: true };
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    const trimmed = input.trim();
    if (!trimmed) {
      e.preventDefault();
      return;
    }

    if (isShowMore(trimmed)) {
      e.preventDefault();
      setInput("");
      pushLocal({ kind: "user", text: trimmed });
      // Find latest get_menu card
      let latestKey: string | null = null;
      let latestPayload: GetMenuCardPayload | null = null;
      for (let i = messages.length - 1; i >= 0 && !latestPayload; i--) {
        const invs = messages[i].toolInvocations ?? [];
        for (let j = invs.length - 1; j >= 0; j--) {
          const inv = invs[j];
          if (inv.toolName === "get_menu" && "result" in inv) {
            const env = (inv as { result: { ok?: boolean; data?: unknown } }).result;
            if (env?.ok && isMenuPayload(env.data)) {
              latestKey = `${messages[i].id}-${j}`;
              latestPayload = env.data;
              break;
            }
          }
        }
      }
      if (latestKey && latestPayload) {
        const st = menuPages[latestKey];
        if (!(st ? st.hasMore : Boolean(latestPayload.has_more))) {
          pushLocal({ kind: "assistant", text: `All dishes from ${latestPayload.restaurant.name} are already shown.` });
        } else {
          const r = await loadMoreMenu(latestKey, latestPayload);
          if (r) {
            pushLocal({ kind: "assistant", text: `Loaded ${r.loaded} more dishes (${r.shown} of ${r.total} shown).` });
          }
        }
      } else {
        pushLocal({ kind: "assistant", text: "Open a restaurant menu first to load more dishes." });
      }
      return;
    }

    if (isHistoryAsk(trimmed)) {
      e.preventDefault();
      setInput("");
      pushLocal({ kind: "user", text: trimmed });
      const res = await fetch("/api/orders?limit=50");
      if (res.ok) {
        const d = await res.json();
        pushLocal({ kind: "history", orders: d.orders ?? [] });
      }
      return;
    }

    handleSubmit(e);
  }

  return (
    <>
      {/* Floating Genie button on every page */}
      {!drawerOpen && (
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className={`fixed right-4 z-40 inline-flex items-center gap-2 rounded-full bg-[#0F4C3A] px-4 py-3 text-sm font-bold text-white shadow-lg shadow-[#0F4C3A]/30 transition hover:scale-[1.03] hover:bg-[#0A3629] sm:bottom-6 sm:right-6 ${
            totalCartItems > 0 && pathname.startsWith("/restaurants")
              ? "bottom-20"
              : "bottom-5"
          }`}
          aria-label="Open Genie chat assistant"
        >
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#D97706]">
            <Sparkles className="h-3.5 w-3.5 text-white" />
          </span>
          <span>Ask Genie</span>
        </button>
      )}

      {/* Slide-over drawer (full-screen sheet on mobile) */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/35 backdrop-blur-[1px]">
          <div className="flex h-full w-full flex-col bg-[#F7F5F0] shadow-2xl sm:max-w-[440px]">
            {/* Drawer header */}
            <div className="flex items-center justify-between border-b border-[#E4DFD3] bg-[#0F4C3A] px-4 py-3.5 text-white">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#D97706]">
                  <Sparkles className="h-4 w-4 text-white" />
                </span>
                <div>
                  <h2 className="text-sm font-bold leading-tight">Genie Assistant</h2>
                  <p className="text-[11px] text-emerald-100">
                    Shares your live cart
                    {cart?.total_amount ? ` · ₹${cart.total_amount}` : ""}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <Link
                  href="/chat"
                  onClick={() => setDrawerOpen(false)}
                  className="rounded-lg p-2 text-emerald-100 transition hover:bg-white/10 hover:text-white"
                  title="Open full chat"
                >
                  <Maximize2 className="h-4 w-4" />
                </Link>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="rounded-lg p-2 text-emerald-100 transition hover:bg-white/10 hover:text-white"
                  aria-label="Close Genie"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {!user ? (
              <div className="flex flex-1 flex-col items-center justify-center space-y-4 p-6 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#E6F2ED] text-[#0F4C3A]">
                  <LogIn className="h-6 w-6" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-base font-bold text-[#15211C]">
                    Sign in to chat with Genie
                  </h3>
                  <p className="text-xs text-[#58665F]">
                    Genie checks every dish against your saved diet, allergens, and delivery address.
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      router.push("/login");
                    }}
                    className="btn-primary text-sm"
                  >
                    Log in
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      router.push("/signup");
                    }}
                    className="btn-secondary text-sm"
                  >
                    Sign up
                  </button>
                </div>
              </div>
            ) : (
              <>
                {chatError && (
                  <div className="flex items-start gap-2 border-b border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{chatError}</span>
                  </div>
                )}

                {/* Shared cart bar inside drawer */}
                {totalCartItems > 0 && (
                  <Link
                    href="/cart"
                    onClick={() => setDrawerOpen(false)}
                    className="flex items-center justify-between border-b border-[#E4DFD3] bg-[#E6F2ED] px-4 py-2 text-xs font-semibold text-[#0F4C3A] hover:bg-[#d7ebe2]"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <ShoppingBag className="h-3.5 w-3.5" />
                      {totalCartItems} item{totalCartItems === 1 ? "" : "s"} in cart
                      {cart?.restaurant_name ? ` · ${cart.restaurant_name}` : ""}
                    </span>
                    <span>₹{cart?.total_amount ?? 0} →</span>
                  </Link>
                )}

                {/* Messages */}
                <div className="flex-1 space-y-3 overflow-y-auto p-3">
                  {messages.length === 0 && localEntries.length === 0 && (
                    <div className="space-y-3 py-6 text-center">
                      <p className="text-xs text-[#58665F]">
                        Ask Genie in English to find safe dishes, edit your cart, or place an order:
                      </p>
                      <div className="flex flex-wrap justify-center gap-1.5">
                        {[
                          "show restaurants near me",
                          "spicy veg under 300",
                          "preview my order",
                          "show my order history",
                        ].map((q) => (
                          <button
                            key={q}
                            type="button"
                            onClick={async () => {
                              if (isHistoryAsk(q)) {
                                pushLocal({ kind: "user", text: q });
                                const r = await fetch("/api/orders?limit=50");
                                if (r.ok) {
                                  const d = await r.json();
                                  pushLocal({ kind: "history", orders: d.orders ?? [] });
                                }
                                return;
                              }
                              void append({ role: "user", content: q });
                            }}
                            className="rounded-full border border-[#E4DFD3] bg-white px-3 py-1.5 text-xs font-medium text-[#15211C] hover:border-[#0F4C3A] hover:bg-[#E6F2ED]"
                          >
                            {q}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {messages.map((m) => (
                    <div key={m.id} className="space-y-2">
                      {m.content && (
                        <div className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                          <div
                            className={`max-w-[90%] rounded-2xl px-3.5 py-2 text-sm whitespace-pre-wrap ${
                              m.role === "user"
                                ? "bg-[#0F4C3A] text-white"
                                : "border border-[#E4DFD3] bg-white text-[#15211C]"
                            }`}
                          >
                            {m.content}
                          </div>
                        </div>
                      )}

                      {m.toolInvocations?.map((inv, idx) => {
                        if (!("result" in inv)) return null;
                        const env = (inv as { result: { ok?: boolean; data?: unknown } }).result;
                        if (!env?.ok) return null;
                        const key = `${m.id}-${idx}`;

                        if (inv.toolName === "search_restaurants" && isSearchPayload(env.data)) {
                          return (
                            <RestaurantCardGrid
                              key={key}
                              data={env.data}
                              disabled={isLoading}
                              onViewMenu={(r: RestaurantCardData) =>
                                void append({
                                  role: "user",
                                  content: `Show me the menu for ${r.name} (${r.id})`,
                                })
                              }
                            />
                          );
                        }

                        if (inv.toolName === "get_menu" && isMenuPayload(env.data)) {
                          const p = env.data;
                          const st = menuPages[key];
                          const dishes = [...p.dishes, ...(st?.extraDishes ?? [])];
                          return (
                            <MenuCardPanel
                              key={key}
                              data={p}
                              dishes={dishes}
                              totalMatching={st?.totalMatching ?? p.total_matching ?? p.total_dishes}
                              hasMore={st ? st.hasMore : Boolean(p.has_more)}
                              loadingMore={Boolean(st?.loadingMore)}
                              onLoadMore={() => void loadMoreMenu(key, p)}
                              cartQuantities={cartQuantities}
                              onAddDish={async (dishId) => {
                                const res = await addDish(dishId, { quantity: 1, mode: "add" });
                                return { ok: res.ok, error: res.error };
                              }}
                            />
                          );
                        }

                        if (inv.toolName === "preview_order" && isPreviewPayload(env.data)) {
                          return (
                            <OrderPreviewCard
                              key={key}
                              preview={env.data}
                              alreadyConfirmed={Boolean(confirmedIds[env.data.confirmation_id])}
                              onConfirm={handleConfirmOrder}
                            />
                          );
                        }

                        if (inv.toolName === "place_order" && isOrderPayload(env.data)) {
                          return <OrderConfirmedCard key={key} order={env.data} />;
                        }

                        if (inv.toolName === "get_order_history" && isHistoryPayload(env.data)) {
                          return <OrderHistoryCard key={key} orders={env.data.orders} />;
                        }

                        return null;
                      })}
                    </div>
                  ))}

                  {localEntries.map((entry) => {
                    if (entry.kind === "user") {
                      return (
                        <div key={entry.id} className="flex justify-end">
                          <div className="max-w-[90%] rounded-2xl bg-[#0F4C3A] px-3.5 py-2 text-sm text-white">
                            {entry.text}
                          </div>
                        </div>
                      );
                    }
                    if (entry.kind === "assistant") {
                      return (
                        <div key={entry.id} className="flex justify-start">
                          <div className="max-w-[90%] rounded-2xl border border-[#E4DFD3] bg-white px-3.5 py-2 text-sm text-[#15211C]">
                            {entry.text}
                          </div>
                        </div>
                      );
                    }
                    if (entry.kind === "confirmed") {
                      return <OrderConfirmedCard key={entry.id} order={entry.order} />;
                    }
                    return <OrderHistoryCard key={entry.id} orders={entry.orders} />;
                  })}

                  {isLoading && (
                    <div className="text-xs text-[#58665F]">Genie is thinking...</div>
                  )}
                  <div ref={endRef} />
                </div>

                {/* Input */}
                <form
                  onSubmit={onSubmit}
                  className="flex items-center gap-2 border-t border-[#E4DFD3] bg-white p-3"
                >
                  <input
                    value={input}
                    onChange={handleInputChange}
                    placeholder="Ask Genie anything to order..."
                    className="min-w-0 flex-1 rounded-xl border border-[#E4DFD3] bg-[#F7F5F0] px-3 py-2.5 text-sm focus:border-[#0F4C3A] focus:bg-white focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={isLoading || !input.trim()}
                    className="btn-primary inline-flex shrink-0 items-center justify-center p-2.5"
                    aria-label="Send message"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                </form>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
