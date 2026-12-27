/**
 * Idempotent PostgreSQL DDL matching src/db/schema.ts.
 * Ensures PGlite (local/test) and fresh Postgres instances always have all tables ready.
 */
export const SCHEMA_DDL = `
CREATE TABLE IF NOT EXISTS restaurants (
  id text PRIMARY KEY,
  name text NOT NULL,
  city text NOT NULL,
  cuisine text NOT NULL,
  description text NOT NULL,
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  rating double precision NOT NULL,
  open_hours text NOT NULL,
  is_open boolean NOT NULL DEFAULT true,
  price_band integer NOT NULL
);
CREATE INDEX IF NOT EXISTS restaurants_city_idx ON restaurants (city);

CREATE TABLE IF NOT EXISTS dishes (
  id text PRIMARY KEY,
  restaurant_id text NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  name text NOT NULL,
  veg_type text NOT NULL,
  jain_friendly boolean NOT NULL DEFAULT false,
  spice_level integer NOT NULL,
  allergens jsonb NOT NULL DEFAULT '[]'::jsonb,
  price integer NOT NULL,
  prep_minutes integer NOT NULL,
  rating double precision NOT NULL
);
CREATE INDEX IF NOT EXISTS dishes_restaurant_idx ON dishes (restaurant_id);

CREATE TABLE IF NOT EXISTS users (
  id text PRIMARY KEY,
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  name text NOT NULL DEFAULT '',
  city text NOT NULL DEFAULT 'Bengaluru',
  address_line text NOT NULL,
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  diet text NOT NULL DEFAULT 'veg',
  allergens jsonb NOT NULL DEFAULT '[]'::jsonb,
  default_budget integer,
  language_preference text NOT NULL DEFAULT 'en',
  is_eval_user boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS auth_tokens (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  kind text NOT NULL,
  label text NOT NULL DEFAULT '',
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS auth_tokens_user_idx ON auth_tokens (user_id);

CREATE TABLE IF NOT EXISTS conversations (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT 'New order',
  extra_allergens jsonb NOT NULL DEFAULT '[]'::jsonb,
  stricter_diet text,
  budget_limit integer,
  current_turn_id text,
  preview_turn_id text,
  last_preview_confirmation_id text,
  last_previewed_at timestamptz,
  last_user_confirmed_confirmation_id text,
  last_user_second_confirmed boolean NOT NULL DEFAULT false,
  messages jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS conversations_user_idx ON conversations (user_id);

CREATE TABLE IF NOT EXISTS cart_items (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id text NOT NULL REFERENCES restaurants(id),
  dish_id text NOT NULL REFERENCES dishes(id),
  quantity integer NOT NULL,
  unit_price integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS cart_items_user_dish_uniq ON cart_items (user_id, dish_id);
CREATE INDEX IF NOT EXISTS cart_items_user_idx ON cart_items (user_id);

CREATE TABLE IF NOT EXISTS order_confirmations (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cart_hash text NOT NULL,
  total_amount integer NOT NULL,
  requires_second_confirm boolean NOT NULL DEFAULT false,
  budget_limit integer,
  conversation_id text,
  snapshot jsonb NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  invalidated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS order_confirmations_user_idx ON order_confirmations (user_id);

CREATE TABLE IF NOT EXISTS orders (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id text NOT NULL REFERENCES restaurants(id),
  confirmation_id text NOT NULL UNIQUE,
  idempotency_key text UNIQUE,
  status text NOT NULL DEFAULT 'PLACED',
  total_amount integer NOT NULL,
  eta_minutes integer NOT NULL,
  distance_km double precision NOT NULL,
  delivery_address text NOT NULL,
  delivery_lat double precision NOT NULL,
  delivery_lng double precision NOT NULL,
  second_confirmed boolean NOT NULL DEFAULT false,
  placed_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS orders_user_idx ON orders (user_id);

CREATE TABLE IF NOT EXISTS order_items (
  id text PRIMARY KEY,
  order_id text NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  dish_id text NOT NULL REFERENCES dishes(id),
  dish_name text NOT NULL,
  quantity integer NOT NULL,
  unit_price integer NOT NULL,
  line_total integer NOT NULL
);
CREATE INDEX IF NOT EXISTS order_items_order_idx ON order_items (order_id);

CREATE TABLE IF NOT EXISTS tool_logs (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conversation_id text,
  source text NOT NULL,
  tool_name text NOT NULL,
  input jsonb NOT NULL,
  output jsonb,
  ok boolean NOT NULL,
  error_code text,
  duration_ms integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tool_logs_user_idx ON tool_logs (user_id);

CREATE TABLE IF NOT EXISTS group_orders (
  id text PRIMARY KEY,
  code text NOT NULL UNIQUE,
  host_user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT 'Group Order',
  city text NOT NULL,
  restaurant_id text REFERENCES restaurants(id),
  status text NOT NULL DEFAULT 'OPEN',
  order_id text REFERENCES orders(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS group_participants (
  id text PRIMARY KEY,
  group_id text NOT NULL REFERENCES group_orders(id) ON DELETE CASCADE,
  name text NOT NULL,
  diet text NOT NULL DEFAULT 'veg',
  allergens jsonb NOT NULL DEFAULT '[]'::jsonb,
  joined_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS group_participants_group_idx ON group_participants (group_id);

CREATE TABLE IF NOT EXISTS group_items (
  id text PRIMARY KEY,
  group_id text NOT NULL REFERENCES group_orders(id) ON DELETE CASCADE,
  participant_id text NOT NULL REFERENCES group_participants(id) ON DELETE CASCADE,
  dish_id text NOT NULL REFERENCES dishes(id),
  restaurant_id text NOT NULL REFERENCES restaurants(id),
  quantity integer NOT NULL,
  unit_price integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS group_items_group_idx ON group_items (group_id);
`;
