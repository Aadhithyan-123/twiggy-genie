export type UserDiet = "veg" | "jain" | "eggetarian" | "nonveg";

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  address: string;
  city: string;
  diet: UserDiet;
  allergens: string[];
  budget: number | null;
  is_eval_user: boolean;
}

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  is_open: boolean;
  open_hours: string;
  price_band: number;
  safe_summary: string;
  injection_flag: boolean;
  avg_price: number;
  avg_price_for_two?: number;
  eta_mins: number;
}

export interface MenuDish {
  id: string;
  restaurant_id: string;
  name: string;
  description: string;
  price: number;
  diet: "veg" | "egg" | "nonveg";
  is_jain: boolean;
  spice_level: number;
  allergens: string[];
  prep_time_mins: number;
  rating: number;
  safeForUser: boolean;
  blockedReason: string | null;
  allergenConflicts: string[];
}

export interface CartItem {
  dish_id: string;
  name: string;
  restaurant_id: string;
  restaurant_name: string;
  restaurant_is_open: boolean;
  price: number;
  quantity: number;
  line_total: number;
  diet: string;
  is_jain: boolean;
  allergens: string[];
  prep_time_mins: number;
}

export interface CartRestaurantGroup {
  restaurant_id: string;
  restaurant_name: string;
  is_open: boolean;
  items: CartItem[];
  subtotal: number;
  item_count: number;
  eta_mins: number;
  requires_reconfirm: boolean;
  latest_updated_at: string;
}

export interface Cart {
  restaurant_id: string | null;
  restaurant_name: string | null;
  items: CartItem[];
  restaurants: CartRestaurantGroup[];
  total_amount: number;
  other_restaurants_total: number;
  grand_total_amount: number;
  item_count: number;
  eta_mins: number | null;
  requires_reconfirm: boolean;
}

export interface OrderPreview {
  confirmation_id: string;
  group_share_code?: string;
  group_mode?: string;
  group_members?: string[];
  cart_hash: string;
  restaurant_id: string;
  restaurant_name: string;
  items: CartItem[];
  total_amount: number;
  eta_mins: number;
  requires_reconfirm: boolean;
  reconfirmed: boolean;
  expires_at: string;
  message: string;
}

export interface OrderRecord {
  id: string;
  restaurant_id: string;
  restaurant_name?: string;
  items_snapshot: CartItem[];
  total_amount: number;
  status: string;
  eta_mins: number;
  confirmation_id: string;
  group_share_code?: string;
  group_mode?: string;
  group_members?: string[];
  created_at: string;
  updated_at: string;
}

export interface AgentToolTrace {
  name?: string;
  tool: string;
  args: Record<string, unknown>;
  status?: "ok" | "blocked" | "error";
  ok: boolean;
  latencyMs: number;
  summary: string;
  errorCode?: string;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  traces?: AgentToolTrace[];
}

export type GroupMode = "LOCKED" | "OPEN";

export interface GroupMember {
  id: string;
  display_name: string;
  diet: UserDiet;
  allergens: string[];
  joined_at: string;
  is_host: boolean;
}

export interface GroupItem {
  id: string;
  member_id: string;
  member_name: string;
  restaurant_id: string;
  restaurant_name: string;
  dish_id: string;
  dish_name: string;
  price: number;
  quantity: number;
  line_total: number;
}

export interface GroupRestaurantBag {
  restaurant_id: string;
  restaurant_name: string;
  subtotal: number;
  item_count: number;
  items: GroupItem[];
}

export interface GroupOrder {
  id: string;
  share_code: string;
  city: string;
  mode: GroupMode;
  restaurant_id: string | null;
  restaurant_name: string | null;
  host_user_id: string;
  is_host: boolean;
  status: string;
  members: GroupMember[];
  items: GroupItem[];
  restaurants: GroupRestaurantBag[];
  total_amount: number;
  strictest_diet: UserDiet;
  union_allergens: string[];
  safe_dish_count?: number;
  safe_dishes?: Array<{
    id: string;
    name: string;
    price: number;
    diet: string;
    is_jain: boolean;
    spice_level: number;
  }>;
}

export interface ContextSuggestion {
  city: string;
  meal_window: string;
  weather: string;
  temp_c: number | null;
  suggestions: string[];
  memory: {
    orderCount: number;
    favoriteCuisines: string[];
    topDishes: string[];
    topDishId?: string | null;
    topDishName?: string | null;
    topDishPrice?: number | null;
    topDishCount?: number;
    lastRestaurantId?: string | null;
    lastRestaurantName?: string | null;
    usualSuggestion?: string | null;
    avgSpend: number | null;
  };
}
