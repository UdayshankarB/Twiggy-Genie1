"use client";

import { useEffect, useState, useCallback, useRef, useMemo } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useChat } from "ai/react";
import {
  Send,
  ShoppingCart,
  Trash2,
  Plus,
  Minus,
  ChevronDown,
  ChevronRight,
  Mic,
  MicOff,
  Volume2,
  Users,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  MessageSquare,
} from "lucide-react";
import { useCart } from "@/components/CartProvider";
import {
  RestaurantCardGrid,
  MenuCardPanel,
  MatchingDishesPanel,
  OrderPreviewCard,
  OrderConfirmedCard,
  OrderHistoryCard,
  type SearchRestaurantsCardPayload,
  type GetMenuCardPayload,
  type MenuDishCardData,
  type RestaurantCardData,
  type PreviewOrderCardPayload,
  type OrderRecordCardPayload,
} from "@/components/ChatCards";

interface CartItem {
  dish_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
}

interface CartState {
  restaurant_name: string | null;
  distance_km: number | null;
  eta_minutes: number | null;
  items: CartItem[];
  item_count: number;
  total_amount: number;
  requires_second_confirm: boolean;
  delivery_address: string;
  warnings: string[];
}

interface UsualOrder {
  dish_id: string;
  dish_name: string;
  restaurant_name: string;
  last_price: number;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

interface PaginatedMenuState {
  restaurantId: string;
  extraDishes: MenuDishCardData[];
  totalMatching: number;
  hasMore: boolean;
  loadingMore: boolean;
}

interface PaginatedSearchDishesState {
  args: Record<string, unknown>;
  dishes: MenuDishCardData[];
  totalCount: number;
  hasMore: boolean;
  loadingMore: boolean;
  title: string;
}

type LocalEntryInput =
  | { kind: "user_text"; text: string }
  | { kind: "assistant_text"; text: string }
  | { kind: "order_confirmed"; order: OrderRecordCardPayload }
  | { kind: "order_history"; orders: OrderRecordCardPayload[] };

type LocalEntry = LocalEntryInput & {
  id: string;
  afterMsgIndex: number;
};

function isSearchRestaurantsPayload(
  val: unknown
): val is SearchRestaurantsCardPayload {
  return (
    Boolean(val) &&
    typeof val === "object" &&
    Array.isArray((val as SearchRestaurantsCardPayload).restaurants)
  );
}

function isGetMenuPayload(val: unknown): val is GetMenuCardPayload {
  return (
    Boolean(val) &&
    typeof val === "object" &&
    Boolean((val as GetMenuCardPayload).restaurant) &&
    Array.isArray((val as GetMenuCardPayload).dishes)
  );
}

function isPreviewOrderPayload(val: unknown): val is PreviewOrderCardPayload {
  return (
    Boolean(val) &&
    typeof val === "object" &&
    typeof (val as PreviewOrderCardPayload).confirmation_id === "string" &&
    Array.isArray((val as PreviewOrderCardPayload).items)
  );
}

function isOrderRecordPayload(val: unknown): val is OrderRecordCardPayload {
  return (
    Boolean(val) &&
    typeof val === "object" &&
    typeof (val as OrderRecordCardPayload).id === "string" &&
    typeof (val as OrderRecordCardPayload).status === "string" &&
    Array.isArray((val as OrderRecordCardPayload).items)
  );
}

function isOrderHistoryPayload(
  val: unknown
): val is { orders: OrderRecordCardPayload[] } {
  return (
    Boolean(val) &&
    typeof val === "object" &&
    Array.isArray((val as { orders?: unknown }).orders)
  );
}

function isShowMoreRequest(text: string): boolean {
  const cleaned = text.trim().toLowerCase().replace(/[.!,?]+/g, "").trim();
  return /^(show more|load more|more|more dishes|next 10|show more dishes|load more dishes|next page|show next 10)$/.test(
    cleaned
  );
}

function isOrderHistoryRequest(text: string): boolean {
  const cleaned = text.trim().toLowerCase().replace(/[.!,?]+/g, "").trim();
  return /\b(show|view|get|list|check|open)\s+(my\s+)?(order history|past orders|previous orders|orders)\b|\b^(my orders|order history|past orders|previous orders)$\b/.test(
    cleaned
  );
}

function buildDishesQueryString(
  args: Record<string, unknown>,
  offset: number,
  limit: number,
  conversationId: string | null
): string {
  const params = new URLSearchParams();
  for (const key of [
    "query",
    "city",
    "cuisine",
    "veg",
    "max_price",
    "spice_level",
    "min_spice_level",
    "max_spice_level",
    "min_rating",
    "max_eta_minutes",
    "open_only",
  ]) {
    const val = args[key];
    if (val !== undefined && val !== null && val !== "") {
      params.set(key, String(val));
    }
  }
  params.set("offset", String(offset));
  params.set("limit", String(limit));
  if (conversationId) params.set("conversationId", conversationId);
  return params.toString();
}

export default function ChatPage() {
  const router = useRouter();
  const { refreshCart: syncGlobalCart, setCartDirect: setGlobalCart, setConversationId: setGlobalConversationId } = useCart();
  const [userChecked, setUserChecked] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [cart, setCart] = useState<CartState | null>(null);
  const [orders, setOrders] = useState<OrderRecordCardPayload[]>([]);
  const [usuals, setUsuals] = useState<UsualOrder[]>([]);
  const [suggestionNote, setSuggestionNote] = useState<string>("");
  const [openTraceIds, setOpenTraceIds] = useState<Record<string, boolean>>({});
  const [listening, setListening] = useState(false);
  const [groupLink, setGroupLink] = useState<string | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const [mobileTab, setMobileTab] = useState<"chat" | "cart">("chat");

  // Client-side pagination state so "Show more" never sends every dish to Gemini
  const [menuPages, setMenuPages] = useState<Record<string, PaginatedMenuState>>({});
  const [searchDishPages, setSearchDishPages] = useState<
    Record<string, PaginatedSearchDishesState>
  >({});
  const [confirmedIds, setConfirmedIds] = useState<Record<string, boolean>>({});
  const [localEntries, setLocalEntries] = useState<LocalEntry[]>([]);
  const [lastPaginatedTarget, setLastPaginatedTarget] = useState<
    { kind: "menu"; key: string } | { kind: "search"; key: string } | null
  >(null);

  const activeSseRef = useRef<EventSource | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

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
      if (convId && convId !== conversationId) {
        setConversationId(convId);
        setGlobalConversationId(convId);
      }
      if (!res.ok) {
        res
          .clone()
          .json()
          .then((d) =>
            setChatError(d?.error?.message ?? "Genie could not respond.")
          )
          .catch(() => setChatError("Request failed."));
      } else {
        setChatError(null);
      }
    },
    onError(err) {
      setChatError(
        err?.message || "Genie encountered an error while replying. Please try again."
      );
    },
    onFinish() {
      void refreshSidebar();
    },
  });

  const refreshSidebar = useCallback(async () => {
    const [cartRes, ordRes, prefRes] = await Promise.all([
      fetch("/api/cart"),
      fetch("/api/orders?limit=50"),
      fetch("/api/preferences"),
    ]);
    if (cartRes.ok) {
      const nextCart = await cartRes.json();
      setCart(nextCart);
      setGlobalCart(nextCart);
    }
    if (ordRes.ok) {
      const d = await ordRes.json();
      setOrders(d.orders ?? []);
    }
    if (prefRes.ok) {
      const p = await prefRes.json();
      setUsuals(p.usuals ?? []);
      setSuggestionNote(
        p.suggestions
          ? `${p.suggestions.meal_slot}: ${p.suggestions.suggestion_note}`
          : ""
      );
    }
  }, []);

  useEffect(() => {
    fetch("/api/auth/me").then((r) => {
      if (r.status === 401) {
        router.push("/login");
        return;
      }
      setUserChecked(true);
      void refreshSidebar();
    });
  }, [router, refreshSidebar]);

  // Track latest active paginated menu/search target whenever new tool results arrive
  useEffect(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const invs = messages[i].toolInvocations ?? [];
      for (let j = invs.length - 1; j >= 0; j--) {
        const inv = invs[j];
        if (!("result" in inv)) continue;
        const env = (inv as { result: { ok?: boolean; data?: unknown } }).result;
        if (!env?.ok) continue;
        if (inv.toolName === "get_menu" && isGetMenuPayload(env.data)) {
          setLastPaginatedTarget({ kind: "menu", key: `${messages[i].id}-${j}` });
          return;
        }
        if (
          inv.toolName === "search_restaurants" &&
          isSearchRestaurantsPayload(env.data)
        ) {
          const key = `${messages[i].id}-${j}`;
          if (searchDishPages[key]) {
            setLastPaginatedTarget({ kind: "search", key });
            return;
          }
        }
      }
    }
  }, [messages, searchDishPages]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, localEntries.length, isLoading]);

  // Phase 8: Subscribe to live order tracking via SSE for the most recent active order
  useEffect(() => {
    const active = orders.find(
      (o) => o.status !== "DELIVERED" && o.status !== "CANCELLED"
    );
    activeSseRef.current?.close();
    if (!active) return;

    const es = new EventSource(`/api/orders/${active.id}/stream`);
    activeSseRef.current = es;
    es.addEventListener("status", (evt) => {
      try {
        const updated = JSON.parse(
          (evt as MessageEvent).data
        ) as OrderRecordCardPayload;
        setOrders((prev) =>
          prev.map((o) => (o.id === updated.id ? updated : o))
        );
      } catch {
        // ignore parse noise
      }
    });
    return () => {
      es.close();
    };
  }, [orders.length > 0 ? orders[0]?.id : null]); // eslint-disable-line react-hooks/exhaustive-deps

  const cartQuantities = useMemo(() => {
    const map: Record<string, number> = {};
    for (const item of cart?.items ?? []) {
      map[item.dish_id] = item.quantity;
    }
    return map;
  }, [cart]);

  const totalCartItems =
    cart?.item_count ??
    (cart?.items ?? []).reduce((s, i) => s + i.quantity, 0);

  const pushLocalEntry = useCallback(
    (entry: LocalEntryInput) => {
      setLocalEntries((prev) => [
        ...prev,
        {
          ...entry,
          id: `local_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          afterMsgIndex: messages.length - 1,
        },
      ]);
    },
    [messages.length]
  );

  /**
   * Calls POST /api/cart which executes the exact same `TWIGGY_TOOLS.add_to_cart`
   * tool, conversation safety checks, allergen/diet blocks, and audit logging.
   */
  async function handleAddDishFromCard(
    dishId: string
  ): Promise<{ ok: boolean; error?: string }> {
    const res = await fetch("/api/cart", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        dish_id: dishId,
        quantity: 1,
        mode: "add",
        source: "genie",
        conversationId,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      return {
        ok: false,
        error: data?.error?.message ?? "Blocked by safety rules.",
      };
    }
    setCart(data);
    setGlobalCart(data);
    void syncGlobalCart();
    return { ok: true };
  }

  /**
   * Loads the next 10 dishes for a restaurant menu directly from REST API
   * without sending every dish to Gemini.
   */
  async function loadMoreMenuDishes(
    traceKey: string,
    payload: GetMenuCardPayload
  ): Promise<{ loaded: number; shown: number; total: number } | null> {
    const existing = menuPages[traceKey];
    const currentOffset =
      payload.dishes.length + (existing?.extraDishes.length ?? 0);
    const totalExpected =
      existing?.totalMatching ?? payload.total_matching ?? payload.total_dishes;

    setMenuPages((prev) => ({
      ...prev,
      [traceKey]: {
        restaurantId: payload.restaurant.id,
        extraDishes: existing?.extraDishes ?? [],
        totalMatching: totalExpected,
        hasMore: existing?.hasMore ?? Boolean(payload.has_more),
        loadingMore: true,
      },
    }));

    const params = new URLSearchParams({
      include_unsafe: "true",
      offset: String(currentOffset),
      limit: "10",
    });
    if (conversationId) params.set("conversationId", conversationId);

    const res = await fetch(
      `/api/restaurants/${encodeURIComponent(payload.restaurant.id)}/menu?${params.toString()}`
    );
    if (!res.ok) {
      setMenuPages((prev) => ({
        ...prev,
        [traceKey]: {
          ...prev[traceKey],
          loadingMore: false,
        },
      }));
      setChatError("Could not load more dishes. Please try again.");
      return null;
    }
    const nextData = (await res.json()) as GetMenuCardPayload;
    const prevExtra = existing?.extraDishes ?? [];
    const seen = new Set([
      ...payload.dishes.map((d) => d.id),
      ...prevExtra.map((d) => d.id),
    ]);
    const appended = nextData.dishes.filter((d) => !seen.has(d.id));
    const nextExtra = [...prevExtra, ...appended];
    const nextTotal = nextData.total_matching ?? totalExpected;
    const nextHasMore = Boolean(nextData.has_more);

    setMenuPages((prev) => ({
      ...prev,
      [traceKey]: {
        restaurantId: payload.restaurant.id,
        extraDishes: nextExtra,
        totalMatching: nextTotal,
        hasMore: nextHasMore,
        loadingMore: false,
      },
    }));
    setLastPaginatedTarget({ kind: "menu", key: traceKey });

    return {
      loaded: appended.length,
      shown: payload.dishes.length + nextExtra.length,
      total: nextTotal,
    };
  }

  /**
   * Loads matching dishes (10 at a time) across search_restaurants filters
   * directly from GET /api/dishes without flooding Gemini.
   */
  async function loadSearchDishesPage(
    traceKey: string,
    args: Record<string, unknown>,
    offset = 0
  ): Promise<{ loaded: number; shown: number; total: number } | null> {
    const existing = searchDishPages[traceKey];
    const title = args.query
      ? `Matching dishes for "${String(args.query)}"`
      : args.cuisine
        ? `Matching ${String(args.cuisine)} dishes`
        : "All matching safe dishes";

    setSearchDishPages((prev) => ({
      ...prev,
      [traceKey]: {
        args,
        dishes: existing?.dishes ?? [],
        totalCount: existing?.totalCount ?? 0,
        hasMore: existing?.hasMore ?? true,
        loadingMore: true,
        title,
      },
    }));

    const qs = buildDishesQueryString(args, offset, 10, conversationId);
    const res = await fetch(`/api/dishes?${qs}`);
    if (!res.ok) {
      setSearchDishPages((prev) => ({
        ...prev,
        [traceKey]: { ...prev[traceKey], loadingMore: false },
      }));
      setChatError("Could not load matching dishes. Please try again.");
      return null;
    }

    const nextData = (await res.json()) as {
      total_count: number;
      has_more: boolean;
      dishes: MenuDishCardData[];
    };
    const prevList = offset === 0 ? [] : existing?.dishes ?? [];
    const seen = new Set(prevList.map((d) => d.id));
    const appended = nextData.dishes.filter((d) => !seen.has(d.id));
    const combined = [...prevList, ...appended];

    setSearchDishPages((prev) => ({
      ...prev,
      [traceKey]: {
        args,
        dishes: combined,
        totalCount: nextData.total_count,
        hasMore: nextData.has_more,
        loadingMore: false,
        title,
      },
    }));
    setLastPaginatedTarget({ kind: "search", key: traceKey });

    return {
      loaded: appended.length,
      shown: combined.length,
      total: nextData.total_count,
    };
  }

  /**
   * Handles "Confirm" button on OrderPreviewCard using the exact same
   * atomic `placeOrder()` server rules (hash, expiry, budget, allergen recheck,
   * and double-submit protection).
   */
  async function handleConfirmOrderFromCard(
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
    const data = await res.json();
    if (!res.ok) {
      return {
        ok: false,
        error: data?.error?.message ?? "Could not confirm order.",
      };
    }
    setConfirmedIds((prev) => ({ ...prev, [confirmationId]: true }));
    pushLocalEntry({ kind: "order_confirmed", order: data });
    await refreshSidebar();
    return { ok: true };
  }

  function handleViewMenuFromCard(restaurant: RestaurantCardData) {
    setMobileTab("chat");
    void append({
      role: "user",
      content: `Show me the menu for ${restaurant.name} (${restaurant.id})`,
    });
  }

  /**
   * Intercepts "show more" and "show my order history" typed in chat:
   * - "show more" fetches the next 10 dishes directly from the REST API
   *   without sending every dish to Gemini.
   * - "show my order history" fetches the authenticated user's own orders
   *   (newest first) and shows an OrderHistoryCard.
   */
  async function handleChatSubmit(e: React.FormEvent<HTMLFormElement>) {
    const trimmed = input.trim();
    if (!trimmed) {
      e.preventDefault();
      return;
    }

    if (isShowMoreRequest(trimmed)) {
      e.preventDefault();
      setInput("");
      pushLocalEntry({ kind: "user_text", text: trimmed });

      if (lastPaginatedTarget?.kind === "menu") {
        // Locate original menu payload
        let targetPayload: GetMenuCardPayload | null = null;
        for (const m of messages) {
          const invs = m.toolInvocations ?? [];
          invs.forEach((inv, idx) => {
            if (
              `${m.id}-${idx}` === lastPaginatedTarget.key &&
              inv.toolName === "get_menu" &&
              "result" in inv
            ) {
              const env = (inv as { result: { ok?: boolean; data?: unknown } }).result;
              if (env?.ok && isGetMenuPayload(env.data)) {
                targetPayload = env.data;
              }
            }
          });
        }
        if (targetPayload) {
          const p = targetPayload as GetMenuCardPayload;
          const st = menuPages[lastPaginatedTarget.key];
          const hasMore = st ? st.hasMore : Boolean(p.has_more);
          if (!hasMore) {
            pushLocalEntry({
              kind: "assistant_text",
              text: `All ${st?.totalMatching ?? p.total_matching ?? p.dishes.length} dishes from ${p.restaurant.name} are already shown.`,
            });
            return;
          }
          const result = await loadMoreMenuDishes(lastPaginatedTarget.key, p);
          if (result) {
            pushLocalEntry({
              kind: "assistant_text",
              text: `Loaded ${result.loaded} more dish${result.loaded === 1 ? "" : "es"} (${result.shown} of ${result.total} shown).`,
            });
          }
          return;
        }
      }

      if (lastPaginatedTarget?.kind === "search") {
        const st = searchDishPages[lastPaginatedTarget.key];
        if (st) {
          if (!st.hasMore) {
            pushLocalEntry({
              kind: "assistant_text",
              text: `All ${st.totalCount} matching dishes are already shown.`,
            });
            return;
          }
          const result = await loadSearchDishesPage(
            lastPaginatedTarget.key,
            st.args,
            st.dishes.length
          );
          if (result) {
            pushLocalEntry({
              kind: "assistant_text",
              text: `Loaded ${result.loaded} more dish${result.loaded === 1 ? "" : "es"} (${result.shown} of ${result.total} shown).`,
            });
          }
          return;
        }
      }

      pushLocalEntry({
        kind: "assistant_text",
        text: "There are no more dishes to load right now. Ask for a restaurant or dish search first.",
      });
      return;
    }

    if (isOrderHistoryRequest(trimmed)) {
      e.preventDefault();
      setInput("");
      pushLocalEntry({ kind: "user_text", text: trimmed });
      const res = await fetch("/api/orders?limit=50");
      if (!res.ok) {
        pushLocalEntry({
          kind: "assistant_text",
          text: "Could not load your order history right now. Please try again.",
        });
        return;
      }
      const data = await res.json();
      const list = (data.orders ?? []) as OrderRecordCardPayload[];
      setOrders(list);
      pushLocalEntry({ kind: "order_history", orders: list });
      return;
    }

    handleSubmit(e);
  }

  async function updateQty(dishId: string, qty: number) {
    const res = await fetch("/api/cart", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        dish_id: dishId,
        quantity: Math.max(0, qty),
        source: "genie",
        conversationId,
      }),
    });
    if (res.ok) {
      const nextCart = await res.json();
      setCart(nextCart);
      setGlobalCart(nextCart);
    } else {
      const err = await res.json().catch(() => null);
      setChatError(err?.error?.message ?? "Could not update cart.");
    }
  }

  async function handleCancelOrder(orderId: string) {
    const res = await fetch(`/api/orders/${orderId}/cancel`, {
      method: "POST",
    });
    if (res.ok) {
      await refreshSidebar();
    }
  }

  async function handleCreateGroup() {
    const res = await fetch("/api/group", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Team Lunch" }),
    });
    if (res.ok) {
      const g = await res.json();
      setGroupLink(`${window.location.origin}/group/${g.code}`);
    }
  }

  // Browser voice input (Web Speech API, English)
  function startVoiceInput() {
    const w = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: SpeechRecognitionEventLike) => void;
        onend: () => void;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: SpeechRecognitionEventLike) => void;
        onend: () => void;
        start: () => void;
      };
    };
    const Rec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Rec) {
      setChatError("Voice input is not supported in this browser.");
      return;
    }
    const rec = new Rec();
    rec.lang = "en-US";
    rec.interimResults = false;
    rec.onresult = (evt) => {
      const transcript = evt.results[0]?.[0]?.transcript ?? "";
      if (transcript) setInput(transcript);
    };
    rec.onend = () => setListening(false);
    setListening(true);
    rec.start();
  }

  function speakText(text: string) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-US";
    window.speechSynthesis.speak(u);
  }

  if (!userChecked) {
    return <div className="py-12 text-center text-stone-500">Loading Genie...</div>;
  }

  const renderLocalEntry = (entry: LocalEntry) => {
    if (entry.kind === "user_text") {
      return (
        <div key={entry.id} className="flex flex-col items-end">
          <div className="max-w-[92%] rounded-2xl bg-orange-600 px-3.5 py-2.5 text-sm text-white sm:max-w-[85%] sm:px-4">
            {entry.text}
          </div>
        </div>
      );
    }
    if (entry.kind === "assistant_text") {
      return (
        <div key={entry.id} className="flex flex-col items-start">
          <div className="max-w-[92%] rounded-2xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-sm text-stone-900 sm:max-w-[85%] sm:px-4">
            {entry.text}
          </div>
        </div>
      );
    }
    if (entry.kind === "order_confirmed") {
      return (
        <div key={entry.id} className="w-full">
          <OrderConfirmedCard order={entry.order} />
        </div>
      );
    }
    return (
      <div key={entry.id} className="w-full">
        <OrderHistoryCard orders={entry.orders} />
      </div>
    );
  };

  return (
    <div className="space-y-3">
      {/* Mobile tab switcher */}
      <div className="flex gap-2 lg:hidden">
        <button
          type="button"
          onClick={() => setMobileTab("chat")}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-semibold transition ${
            mobileTab === "chat"
              ? "border-orange-500 bg-orange-600 text-white"
              : "border-stone-200 bg-white text-stone-700"
          }`}
        >
          <MessageSquare className="h-4 w-4" /> Chat
        </button>
        <button
          type="button"
          onClick={() => setMobileTab("cart")}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-semibold transition ${
            mobileTab === "cart"
              ? "border-orange-500 bg-orange-600 text-white"
              : "border-stone-200 bg-white text-stone-700"
          }`}
        >
          <ShoppingCart className="h-4 w-4" /> Cart &amp; Orders
          {totalCartItems > 0 && (
            <span
              className={`ml-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                mobileTab === "cart"
                  ? "bg-white text-orange-700"
                  : "bg-orange-600 text-white"
              }`}
            >
              {totalCartItems}
            </span>
          )}
        </button>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        {/* Left: Streaming Chat + Interactive Cards + Tool Trace */}
        <section
          className={`card flex h-[calc(100dvh-10.5rem)] min-h-[460px] flex-col overflow-hidden lg:h-[78vh] ${
            mobileTab === "cart" ? "hidden lg:flex" : "flex"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 px-3 py-3 sm:px-4">
            <div className="min-w-0">
              <h1 className="font-bold text-stone-900">Genie AI Assistant</h1>
              <p className="truncate text-xs text-stone-500">
                {suggestionNote || "Ask for dishes, budgets, spice levels, or open restaurants."}
              </p>
            </div>
            <button
              type="button"
              onClick={handleCreateGroup}
              className="btn-secondary inline-flex shrink-0 items-center gap-1.5 px-2.5 py-1.5 text-xs"
            >
              <Users className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Start Group Order</span>
              <span className="sm:hidden">Group</span>
            </button>
          </div>

          {groupLink && (
            <div className="border-b border-purple-200 bg-purple-50 px-4 py-2 text-xs text-purple-900">
              Group order link ready:{" "}
              <a href={groupLink} className="break-all font-semibold underline">
                {groupLink}
              </a>
            </div>
          )}

          {chatError && (
            <div className="flex items-start gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="break-words">{chatError}</span>
            </div>
          )}

          {/* Messages */}
          <div className="flex-1 space-y-4 overflow-y-auto p-3 sm:p-4">
            {localEntries
              .filter((entry) => entry.afterMsgIndex < 0)
              .map(renderLocalEntry)}

            {messages.length === 0 && localEntries.length === 0 && (
              <div className="space-y-4 py-8 text-center">
                <p className="text-sm text-stone-600">
                  Try asking Genie something specific or ambiguous:
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  {[
                    "show restaurants near me",
                    "order something spicy under 300 in 30 minutes",
                    "something nice",
                    "jain food, gluten free",
                    "show my order history",
                  ].map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={async () => {
                        if (isOrderHistoryRequest(prompt)) {
                          pushLocalEntry({ kind: "user_text", text: prompt });
                          const res = await fetch("/api/orders?limit=50");
                          if (res.ok) {
                            const data = await res.json();
                            const list = (data.orders ?? []) as OrderRecordCardPayload[];
                            setOrders(list);
                            pushLocalEntry({ kind: "order_history", orders: list });
                          }
                          return;
                        }
                        void append({ role: "user", content: prompt });
                      }}
                      className="rounded-full border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs text-stone-700 hover:border-orange-200 hover:bg-orange-50"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
                {usuals.length > 0 && (
                  <div className="pt-2">
                    <p className="mb-1.5 text-xs font-medium text-stone-500">
                      Your usual?
                    </p>
                    <div className="flex flex-wrap justify-center gap-2">
                      {usuals.map((u) => (
                        <button
                          key={u.dish_id}
                          type="button"
                          onClick={() =>
                            void append({
                              role: "user",
                              content: `Order my usual: ${u.dish_name} from ${u.restaurant_name}`,
                            })
                          }
                          className="rounded-full border border-green-200 bg-green-50 px-3 py-1 text-xs text-green-800 hover:bg-green-100"
                        >
                          {u.dish_name} · ₹{u.last_price}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {messages.map((m, msgIdx) => (
              <div key={m.id} className="space-y-4">
                <div
                  className={`flex flex-col ${
                    m.role === "user" ? "items-end" : "items-start"
                  }`}
                >
                  {m.content && (
                    <div
                      className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-wrap sm:max-w-[85%] sm:px-4 ${
                        m.role === "user"
                          ? "bg-orange-600 text-white"
                          : "border border-stone-200 bg-stone-50 text-stone-900"
                      }`}
                    >
                      {m.content}
                    </div>
                  )}

                  {m.role === "assistant" && m.content && (
                    <button
                      type="button"
                      onClick={() => speakText(m.content)}
                      className="mt-1 inline-flex items-center gap-1 text-[11px] text-stone-400 hover:text-stone-700"
                      title="Read aloud"
                    >
                      <Volume2 className="h-3 w-3" /> Speak
                    </button>
                  )}

                  {m.toolInvocations && m.toolInvocations.length > 0 && (
                    <div className="mt-2 w-full space-y-2.5">
                      {m.toolInvocations.map((inv, idx) => {
                        const key = `${m.id}-${idx}`;
                        const expanded = Boolean(openTraceIds[key]);
                        const hasResult = "result" in inv;
                        const envelope = hasResult
                          ? (inv as {
                              result: {
                                ok?: boolean;
                                data?: unknown;
                                error?: unknown;
                              };
                            }).result
                          : null;
                        const ok = envelope?.ok !== false;
                        const payload = envelope?.ok ? envelope.data : null;

                        const showRestaurantCards =
                          inv.toolName === "search_restaurants" &&
                          ok &&
                          isSearchRestaurantsPayload(payload);
                        const showMenuCards =
                          inv.toolName === "get_menu" &&
                          ok &&
                          isGetMenuPayload(payload);
                        const showPreviewCard =
                          inv.toolName === "preview_order" &&
                          ok &&
                          isPreviewOrderPayload(payload);
                        const showConfirmedCard =
                          inv.toolName === "place_order" &&
                          ok &&
                          isOrderRecordPayload(payload);
                        const showHistoryCard =
                          inv.toolName === "get_order_history" &&
                          ok &&
                          isOrderHistoryPayload(payload);

                        const menuState = menuPages[key];
                        const menuDishes = showMenuCards
                          ? [
                              ...payload.dishes,
                              ...(menuState?.extraDishes ?? []),
                            ]
                          : [];
                        const menuTotal = showMenuCards
                          ? menuState?.totalMatching ??
                            payload.total_matching ??
                            payload.total_dishes
                          : 0;
                        const menuHasMore = showMenuCards
                          ? menuState
                            ? menuState.hasMore
                            : Boolean(payload.has_more)
                          : false;

                        const searchDishState = searchDishPages[key];
                        const hasRichCard =
                          showRestaurantCards ||
                          showMenuCards ||
                          showPreviewCard ||
                          showConfirmedCard ||
                          showHistoryCard;

                        return (
                          <div key={key} className="w-full space-y-2">
                            {showRestaurantCards && (
                              <>
                                <RestaurantCardGrid
                                  data={payload}
                                  onViewMenu={handleViewMenuFromCard}
                                  onLoadAllDishes={
                                    !searchDishState
                                      ? () =>
                                          void loadSearchDishesPage(
                                            key,
                                            (inv.args ?? {}) as Record<
                                              string,
                                              unknown
                                            >,
                                            0
                                          )
                                      : undefined
                                  }
                                  disabled={isLoading}
                                />
                                {searchDishState && (
                                  <MatchingDishesPanel
                                    title={searchDishState.title}
                                    dishes={searchDishState.dishes}
                                    totalCount={searchDishState.totalCount}
                                    hasMore={searchDishState.hasMore}
                                    loadingMore={searchDishState.loadingMore}
                                    onLoadMore={() =>
                                      void loadSearchDishesPage(
                                        key,
                                        searchDishState.args,
                                        searchDishState.dishes.length
                                      )
                                    }
                                    cartQuantities={cartQuantities}
                                    onAddDish={handleAddDishFromCard}
                                  />
                                )}
                              </>
                            )}

                            {showMenuCards && (
                              <MenuCardPanel
                                data={payload}
                                dishes={menuDishes}
                                totalMatching={menuTotal}
                                hasMore={menuHasMore}
                                loadingMore={Boolean(menuState?.loadingMore)}
                                onLoadMore={() =>
                                  void loadMoreMenuDishes(key, payload)
                                }
                                cartQuantities={cartQuantities}
                                onAddDish={handleAddDishFromCard}
                              />
                            )}

                            {showPreviewCard && (
                              <OrderPreviewCard
                                preview={payload}
                                alreadyConfirmed={Boolean(
                                  confirmedIds[payload.confirmation_id]
                                )}
                                onConfirm={handleConfirmOrderFromCard}
                              />
                            )}

                            {showConfirmedCard && (
                              <OrderConfirmedCard order={payload} />
                            )}

                            {showHistoryCard && (
                              <OrderHistoryCard orders={payload.orders} />
                            )}

                            <div className="max-w-full rounded-lg border border-stone-200 bg-white text-xs sm:max-w-[85%]">
                              <button
                                type="button"
                                onClick={() =>
                                  setOpenTraceIds((prev) => ({
                                    ...prev,
                                    [key]: !prev[key],
                                  }))
                                }
                                className="flex w-full items-center justify-between px-2.5 py-1.5 text-left"
                              >
                                <span className="flex items-center gap-1.5 font-mono text-stone-600">
                                  {expanded ? (
                                    <ChevronDown className="h-3.5 w-3.5" />
                                  ) : (
                                    <ChevronRight className="h-3.5 w-3.5" />
                                  )}
                                  {inv.toolName}
                                  {hasRichCard && (
                                    <span className="font-sans text-[10px] text-stone-400">
                                      (raw trace)
                                    </span>
                                  )}
                                </span>
                                <span
                                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                                    !hasResult
                                      ? "bg-stone-100 text-stone-600"
                                      : ok
                                        ? "bg-green-100 text-green-700"
                                        : "bg-red-100 text-red-700"
                                  }`}
                                >
                                  {!hasResult ? "running" : ok ? "ok" : "blocked"}
                                </span>
                              </button>
                              {expanded && (
                                <pre className="max-h-48 overflow-auto border-t border-stone-100 bg-stone-50 p-2 text-[11px] text-stone-700">
                                  {JSON.stringify(
                                    {
                                      args: inv.args,
                                      ...(hasResult ? { result: envelope } : {}),
                                    },
                                    null,
                                    2
                                  )}
                                </pre>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {localEntries
                  .filter((entry) => entry.afterMsgIndex === msgIdx)
                  .map(renderLocalEntry)}
              </div>
            ))}

            {isLoading && (
              <div className="text-xs text-stone-400">Genie is thinking...</div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Input */}
          <form
            onSubmit={handleChatSubmit}
            className="flex items-center gap-2 border-t border-stone-200 p-2.5 sm:p-3"
          >
            <button
              type="button"
              onClick={startVoiceInput}
              className={`shrink-0 rounded-lg border p-2.5 ${
                listening
                  ? "border-red-400 bg-red-50 text-red-700"
                  : "border-stone-300 bg-white text-stone-600 hover:bg-stone-50"
              }`}
              title="Voice input"
            >
              {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
            <input
              value={input}
              onChange={handleInputChange}
              placeholder="Ask Genie (e.g. spicy veg under 300, show more, yes)..."
              className="min-w-0 flex-1 rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={isLoading || !input.trim()}
              className="btn-primary inline-flex shrink-0 items-center gap-1.5 px-3 py-2 text-sm"
            >
              <Send className="h-4 w-4" />
              <span className="hidden sm:inline">Send</span>
            </button>
          </form>
        </section>

        {/* Right: Live Cart Panel + SSE Order Tracker */}
        <aside
          className={`space-y-4 ${
            mobileTab === "chat" ? "hidden lg:block" : "block"
          }`}
        >
          <div className="card space-y-3 p-4">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 font-bold text-stone-900">
                <ShoppingCart className="h-4 w-4 text-orange-600" /> Live Cart
              </h2>
              <button
                type="button"
                onClick={() => void refreshSidebar()}
                className="rounded p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                title="Refresh"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>

            {!cart || cart.items.length === 0 ? (
              <p className="py-4 text-center text-xs text-stone-500">
                Your cart is empty.
              </p>
            ) : (
              <div className="space-y-3">
                <div className="text-xs text-stone-600">
                  <div className="font-semibold text-stone-800">{cart.restaurant_name}</div>
                  {cart.eta_minutes !== null && (
                    <div>ETA ~{cart.eta_minutes} min ({cart.distance_km} km)</div>
                  )}
                </div>

                <div className="divide-y divide-stone-100">
                  {cart.items.map((item) => (
                    <div key={item.dish_id} className="flex items-center justify-between py-2 text-xs">
                      <div className="min-w-0 pr-2">
                        <div className="truncate font-medium text-stone-900">{item.name}</div>
                        <div className="text-stone-500">₹{item.unit_price} each</div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void updateQty(item.dish_id, item.quantity - 1)}
                          className="rounded border border-stone-200 p-1.5 hover:bg-stone-50"
                        >
                          {item.quantity === 1 ? (
                            <Trash2 className="h-3.5 w-3.5 text-red-600" />
                          ) : (
                            <Minus className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <span className="w-6 text-center font-semibold">{item.quantity}</span>
                        <button
                          type="button"
                          onClick={() => void updateQty(item.dish_id, item.quantity + 1)}
                          className="rounded border border-stone-200 p-1.5 hover:bg-stone-50"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex justify-between border-t border-stone-200 pt-2 text-sm font-bold">
                  <span>Total</span>
                  <span>₹{cart.total_amount}</span>
                </div>

                {cart.warnings.map((w, i) => (
                  <div
                    key={i}
                    className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-[11px] text-amber-800"
                  >
                    {w}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="card space-y-3 p-4">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 font-bold text-stone-900">
                <CheckCircle2 className="h-4 w-4 text-green-600" /> Orders (Live SSE)
              </h2>
              <Link
                href="/orders"
                className="text-[11px] font-semibold text-orange-700 hover:underline"
              >
                My orders
              </Link>
            </div>
            {orders.length === 0 ? (
              <p className="text-xs text-stone-500">No orders yet.</p>
            ) : (
              <div className="space-y-2">
                {orders.slice(0, 5).map((o) => (
                  <div
                    key={o.id}
                    className="space-y-1 rounded-lg border border-stone-200 bg-stone-50 p-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold text-stone-900">
                        {o.restaurant_name}
                      </span>
                      <span className="shrink-0 rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-bold text-orange-800">
                        {o.status}
                      </span>
                    </div>
                    <div className="text-stone-600">
                      ₹{o.total_amount} · ETA ~{o.eta_minutes} min
                    </div>
                    {o.can_cancel && (
                      <button
                        type="button"
                        onClick={() => void handleCancelOrder(o.id)}
                        className="text-[11px] font-semibold text-red-700 hover:underline"
                      >
                        Cancel order
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
