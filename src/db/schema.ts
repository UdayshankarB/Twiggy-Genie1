import {
  pgTable,
  text,
  integer,
  doublePrecision,
  boolean,
  jsonb,
  timestamp,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";

export const restaurants = pgTable(
  "restaurants",
  {
    id: text("id").primaryKey(), // R001..R120
    name: text("name").notNull(),
    city: text("city").notNull(),
    cuisine: text("cuisine").notNull(),
    description: text("description").notNull(), // Untrusted merchant text
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    rating: doublePrecision("rating").notNull(),
    openHours: text("open_hours").notNull(), // e.g. "10:00-23:00", "18:00-02:00"
    isOpen: boolean("is_open").notNull().default(true),
    priceBand: integer("price_band").notNull(), // 1..4
  },
  (t) => [index("restaurants_city_idx").on(t.city)]
);

export const dishes = pgTable(
  "dishes",
  {
    id: text("id").primaryKey(), // D0001..D3000
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    vegType: text("veg_type").notNull(), // "veg" | "egg" | "nonveg"
    jainFriendly: boolean("jain_friendly").notNull().default(false),
    spiceLevel: integer("spice_level").notNull(), // 0..5 in dataset
    allergens: jsonb("allergens").$type<string[]>().notNull().default([]),
    price: integer("price").notNull(), // rupees
    prepMinutes: integer("prep_minutes").notNull(),
    rating: doublePrecision("rating").notNull(),
  },
  (t) => [index("dishes_restaurant_idx").on(t.restaurantId)]
);

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  name: text("name").notNull().default(""),
  city: text("city").notNull().default("Bengaluru"),
  addressLine: text("address_line").notNull(),
  lat: doublePrecision("lat").notNull(),
  lng: doublePrecision("lng").notNull(),
  diet: text("diet").notNull().default("veg"), // veg | jain | eggetarian | nonveg
  allergens: jsonb("allergens").$type<string[]>().notNull().default([]),
  defaultBudget: integer("default_budget"),
  languagePreference: text("language_preference").notNull().default("en"), // en only
  isEvalUser: boolean("is_eval_user").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/**
 * Stores SHA-256 hashes ONLY (never raw tokens) for both web sessions and MCP bearer tokens.
 */
export const authTokens = pgTable(
  "auth_tokens",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    kind: text("kind").notNull(), // "session" | "mcp"
    label: text("label").notNull().default(""),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("auth_tokens_user_idx").on(t.userId)]
);

export interface StoredChatMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  toolTraces?: Array<{
    toolName: string;
    args: Record<string, unknown>;
    result: unknown;
    ok: boolean;
    durationMs?: number;
  }>;
  createdAt: string;
}

export const conversations = pgTable(
  "conversations",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull().default("New order"),
    // Monotonic session safety overrides: chat can ADD restrictions, never remove them.
    extraAllergens: jsonb("extra_allergens")
      .$type<string[]>()
      .notNull()
      .default([]),
    stricterDiet: text("stricter_diet"), // nullable; can only tighten
    budgetLimit: integer("budget_limit"), // nullable; e.g. "under 300"
    // Server-side turn guard enforcing preview_order and place_order are never in the same turn
    currentTurnId: text("current_turn_id"),
    previewTurnId: text("preview_turn_id"),
    lastPreviewConfirmationId: text("last_preview_confirmation_id"),
    lastPreviewedAt: timestamp("last_previewed_at", { withTimezone: true }),
    lastUserConfirmedConfirmationId: text("last_user_confirmed_confirmation_id"),
    lastUserSecondConfirmed: boolean("last_user_second_confirmed")
      .notNull()
      .default(false),
    messages: jsonb("messages")
      .$type<StoredChatMessage[]>()
      .notNull()
      .default([]),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("conversations_user_idx").on(t.userId)]
);

export const cartItems = pgTable(
  "cart_items",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id),
    quantity: integer("quantity").notNull(),
    unitPrice: integer("unit_price").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("cart_items_user_dish_uniq").on(t.userId, t.dishId),
    index("cart_items_user_idx").on(t.userId),
  ]
);

export const orderConfirmations = pgTable(
  "order_confirmations",
  {
    id: text("id").primaryKey(), // confirmation_id
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    cartHash: text("cart_hash").notNull(),
    totalAmount: integer("total_amount").notNull(),
    requiresSecondConfirm: boolean("requires_second_confirm")
      .notNull()
      .default(false),
    budgetLimit: integer("budget_limit"),
    conversationId: text("conversation_id"),
    snapshot: jsonb("snapshot").$type<Record<string, unknown>>().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    invalidatedAt: timestamp("invalidated_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("order_confirmations_user_idx").on(t.userId)]
);

export const orders = pgTable(
  "orders",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id),
    confirmationId: text("confirmation_id").notNull().unique(),
    idempotencyKey: text("idempotency_key").unique(),
    status: text("status").notNull().default("PLACED"), // live status derived from timestamps
    totalAmount: integer("total_amount").notNull(),
    etaMinutes: integer("eta_minutes").notNull(),
    distanceKm: doublePrecision("distance_km").notNull(),
    deliveryAddress: text("delivery_address").notNull(),
    deliveryLat: doublePrecision("delivery_lat").notNull(),
    deliveryLng: doublePrecision("delivery_lng").notNull(),
    secondConfirmed: boolean("second_confirmed").notNull().default(false),
    placedAt: timestamp("placed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("orders_user_idx").on(t.userId)]
);

export const orderItems = pgTable(
  "order_items",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id),
    dishName: text("dish_name").notNull(),
    quantity: integer("quantity").notNull(),
    unitPrice: integer("unit_price").notNull(),
    lineTotal: integer("line_total").notNull(),
  },
  (t) => [index("order_items_order_idx").on(t.orderId)]
);

export const toolLogs = pgTable(
  "tool_logs",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id"),
    source: text("source").notNull(), // mcp | genie | rest | eval
    toolName: text("tool_name").notNull(),
    input: jsonb("input").$type<Record<string, unknown>>().notNull(),
    output: jsonb("output").$type<unknown>(),
    ok: boolean("ok").notNull(),
    errorCode: text("error_code"),
    durationMs: integer("duration_ms").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("tool_logs_user_idx").on(t.userId)]
);

// Phase 8: Group orders from a shared link
export const groupOrders = pgTable("group_orders", {
  id: text("id").primaryKey(),
  code: text("code").notNull().unique(),
  hostUserId: text("host_user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  title: text("title").notNull().default("Group Order"),
  city: text("city").notNull(),
  restaurantId: text("restaurant_id").references(() => restaurants.id),
  status: text("status").notNull().default("OPEN"), // OPEN | LOCKED | PLACED | CANCELLED
  orderId: text("order_id").references(() => orders.id),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

export const groupParticipants = pgTable(
  "group_participants",
  {
    id: text("id").primaryKey(),
    groupId: text("group_id")
      .notNull()
      .references(() => groupOrders.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    diet: text("diet").notNull().default("veg"),
    allergens: jsonb("allergens").$type<string[]>().notNull().default([]),
    joinedAt: timestamp("joined_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("group_participants_group_idx").on(t.groupId)]
);

export const groupItems = pgTable(
  "group_items",
  {
    id: text("id").primaryKey(),
    groupId: text("group_id")
      .notNull()
      .references(() => groupOrders.id, { onDelete: "cascade" }),
    participantId: text("participant_id")
      .notNull()
      .references(() => groupParticipants.id, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id),
    quantity: integer("quantity").notNull(),
    unitPrice: integer("unit_price").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("group_items_group_idx").on(t.groupId)]
);
