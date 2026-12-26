CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'diet_type') THEN
    CREATE TYPE diet_type AS ENUM ('veg', 'jain', 'eggetarian', 'nonveg');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'dish_diet_type') THEN
    CREATE TYPE dish_diet_type AS ENUM ('veg', 'egg', 'nonveg');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'order_status') THEN
    CREATE TYPE order_status AS ENUM (
      'PLACED',
      'ACCEPTED',
      'PREPARING',
      'OUT_FOR_DELIVERY',
      'DELIVERED',
      'CANCELLED'
    );
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT 'Twiggy User',
  address TEXT NOT NULL DEFAULT 'City Centre',
  city TEXT NOT NULL DEFAULT 'Bengaluru',
  diet diet_type NOT NULL DEFAULT 'veg',
  allergens TEXT[] NOT NULL DEFAULT '{}',
  budget INT CHECK (budget IS NULL OR budget > 0),
  is_eval_user BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Hashed server-side bearer sessions (supports expiry & explicit revocation)
CREATE TABLE IF NOT EXISTS sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT UNIQUE NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS restaurants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  cuisine TEXT NOT NULL,
  rating NUMERIC(3, 2) NOT NULL CHECK (rating >= 0 AND rating <= 5),
  is_open BOOLEAN NOT NULL DEFAULT TRUE,
  open_hours TEXT NOT NULL DEFAULT '10:00-23:00',
  price_band INT NOT NULL DEFAULT 2 CHECK (price_band BETWEEN 1 AND 4),
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  raw_description TEXT NOT NULL DEFAULT '',
  safe_summary TEXT NOT NULL DEFAULT '',
  injection_flag BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS dishes (
  id TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price INT NOT NULL CHECK (price > 0),
  diet dish_diet_type NOT NULL,
  is_jain BOOLEAN NOT NULL DEFAULT FALSE,
  spice_level INT NOT NULL CHECK (spice_level BETWEEN 0 AND 5),
  allergens TEXT[] NOT NULL DEFAULT '{}',
  prep_time_mins INT NOT NULL CHECK (prep_time_mins > 0),
  rating NUMERIC(3, 2) NOT NULL DEFAULT 4.0 CHECK (rating >= 0 AND rating <= 5)
);

CREATE TABLE IF NOT EXISTS cart_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  dish_id TEXT NOT NULL REFERENCES dishes(id) ON DELETE CASCADE,
  quantity INT NOT NULL CHECK (quantity > 0 AND quantity <= 50),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, dish_id)
);

CREATE TABLE IF NOT EXISTS confirmations (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id TEXT REFERENCES restaurants(id),
  cart_hash TEXT NOT NULL,
  total_amount INT NOT NULL CHECK (total_amount >= 0),
  requires_reconfirm BOOLEAN NOT NULL DEFAULT FALSE,
  reconfirmed BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
  items_snapshot JSONB NOT NULL,
  total_amount INT NOT NULL CHECK (total_amount >= 0),
  status order_status NOT NULL DEFAULT 'PLACED',
  eta_mins INT NOT NULL CHECK (eta_mins > 0),
  confirmation_id TEXT UNIQUE NOT NULL REFERENCES confirmations(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Bonus: Group orders (/group/:shareCode) with union-allergen & strictest-diet checking
CREATE TABLE IF NOT EXISTS group_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  share_code TEXT UNIQUE NOT NULL,
  host_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id TEXT REFERENCES restaurants(id),
  city TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'LOCKED' CHECK (mode IN ('LOCKED', 'OPEN')),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'LOCKED', 'PLACED', 'CANCELLED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS group_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_order_id UUID NOT NULL REFERENCES group_orders(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  display_name TEXT NOT NULL,
  diet diet_type NOT NULL DEFAULT 'veg',
  allergens TEXT[] NOT NULL DEFAULT '{}',
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (group_order_id, display_name)
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions(token_hash);
CREATE INDEX IF NOT EXISTS idx_restaurants_city ON restaurants(city);
CREATE INDEX IF NOT EXISTS idx_restaurants_cuisine ON restaurants(cuisine);
CREATE INDEX IF NOT EXISTS idx_restaurants_city_open ON restaurants(city, is_open);
CREATE INDEX IF NOT EXISTS idx_dishes_restaurant_id ON dishes(restaurant_id);
CREATE INDEX IF NOT EXISTS idx_dishes_diet ON dishes(diet);
CREATE INDEX IF NOT EXISTS idx_dishes_price ON dishes(price);
CREATE INDEX IF NOT EXISTS idx_cart_items_user_id ON cart_items(user_id);
CREATE INDEX IF NOT EXISTS idx_confirmations_user_id ON confirmations(user_id);
CREATE INDEX IF NOT EXISTS idx_confirmations_id ON confirmations(id);
CREATE INDEX IF NOT EXISTS idx_orders_user_id ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_confirmation_id ON orders(confirmation_id);
CREATE INDEX IF NOT EXISTS idx_group_orders_share_code ON group_orders(share_code);
CREATE TABLE IF NOT EXISTS group_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_order_id UUID NOT NULL REFERENCES group_orders(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES group_members(id) ON DELETE CASCADE,
  dish_id TEXT NOT NULL REFERENCES dishes(id) ON DELETE CASCADE,
  quantity INT NOT NULL CHECK (quantity > 0 AND quantity <= 50),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (group_order_id, member_id, dish_id)
);

CREATE INDEX IF NOT EXISTS idx_group_members_group_id ON group_members(group_order_id);
CREATE INDEX IF NOT EXISTS idx_group_items_group_id ON group_items(group_order_id);

-- Idempotent migrations for existing databases
ALTER TABLE confirmations ADD COLUMN IF NOT EXISTS restaurant_id TEXT REFERENCES restaurants(id);
ALTER TABLE group_orders ADD COLUMN IF NOT EXISTS mode TEXT NOT NULL DEFAULT 'LOCKED';
ALTER TABLE cart_items ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_city TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_address TEXT;

ALTER TABLE cart_items ADD COLUMN IF NOT EXISTS group_share_code TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS group_share_code TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS group_mode TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS group_members TEXT[];

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user_id ON password_reset_tokens(user_id);
