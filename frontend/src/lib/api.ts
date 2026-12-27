import type {
  AgentToolTrace,
  Cart,
  ContextSuggestion,
  GroupMode,
  GroupOrder,
  MenuDish,
  OrderPreview,
  OrderRecord,
  Restaurant,
  UserDiet,
  UserProfile,
} from "../types";

function resolveApiBase(): string {
  const explicit = (import.meta.env.VITE_API_BASE ?? import.meta.env.VITE_API_BASE_URL ?? "")
    .trim()
    .replace(/\/+$/, "");
  if (explicit) return explicit;
  if (typeof window !== "undefined") {
    const { hostname } = window.location;
    if (hostname === "localhost" || hostname === "127.0.0.1") {
      return "http://127.0.0.1:3001";
    }
  }
  return "";
}

const BASE = resolveApiBase();

function getToken(): string | null {
  return localStorage.getItem("twiggy_token");
}

export function setToken(token: string | null): void {
  if (token) localStorage.setItem("twiggy_token", token);
  else localStorage.removeItem("twiggy_token");
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type") && init.body) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, { ...init, headers });
  } catch {
    throw new Error(
      BASE
        ? `Cannot reach backend server at ${BASE}. Make sure the backend is running and CORS_ORIGINS allows this site.`
        : "Cannot reach the backend API server. Make sure the backend is running on port 3001 (or set VITE_API_BASE when using a separate API host).",
    );
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  signup: (payload: {
    email: string;
    password: string;
    name: string;
    city: string;
    diet: UserDiet;
    allergens: string[];
    budget: number | null;
  }) => request<{ token: string; user: UserProfile }>("/api/auth/signup", { method: "POST", body: JSON.stringify(payload) }),

  login: (email: string, password: string) =>
    request<{ token: string; user: UserProfile }>("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) }),

  me: () => request<{ user: UserProfile }>("/api/auth/me"),

  logout: () => request<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),

  requestPasswordReset: (email: string) =>
    request<{ ok: boolean; token?: string; expires_in_seconds: number; message: string }>(
      "/api/auth/forgot-password/request",
      {
        method: "POST",
        body: JSON.stringify({ email }),
      },
    ),

  resetPasswordWithToken: (token: string, newPassword: string) =>
    request<{ ok: boolean; message: string }>("/api/auth/forgot-password/reset", {
      method: "POST",
      body: JSON.stringify({ token, newPassword }),
    }),

  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: boolean; message: string }>("/api/auth/change-password", {
      method: "POST",
      body: JSON.stringify({ currentPassword, newPassword }),
    }),

  deleteAccount: () =>
    request<{ ok: boolean; message: string }>("/api/auth/account", { method: "DELETE" }),

  updateProfile: (payload: {
    name?: string;
    address?: string;
    city?: string;
    diet?: UserDiet;
    allergens?: string[];
    budget?: number | null;
  }) => request<{ user: UserProfile }>("/api/auth/profile", { method: "PATCH", body: JSON.stringify(payload) }),

  evalToken: (payload: { diet: UserDiet; allergens: string[]; city: string; budget: number }) =>
    request<{ token: string }>("/api/eval/token", { method: "POST", body: JSON.stringify(payload) }),

  restaurants: (params: Record<string, string>) => {
    const qs = new URLSearchParams(params).toString();
    return request<{ count: number; restaurants: Restaurant[] }>(`/api/restaurants${qs ? `?${qs}` : ""}`);
  },

  menu: (restaurantId: string) =>
    request<{ restaurant: Restaurant; dishes: MenuDish[] }>(`/api/restaurants/${encodeURIComponent(restaurantId)}/menu`),

  cart: () => request<Cart>("/api/cart"),

  addToCart: (dishId: string, quantity = 1) =>
    request<Cart>("/api/cart/items", { method: "POST", body: JSON.stringify({ dishId, quantity }) }),

  updateCartQty: (dishId: string, quantity: number) =>
    request<Cart>(`/api/cart/items/${encodeURIComponent(dishId)}`, { method: "PATCH", body: JSON.stringify({ quantity }) }),

  clearCart: (restaurantId?: string) => {
    const qs = restaurantId ? `?restaurantId=${encodeURIComponent(restaurantId)}` : "";
    return request<Cart>(`/api/cart${qs}`, { method: "DELETE" });
  },

  previewOrder: (reconfirmHighValue = false, restaurantId?: string) =>
    request<OrderPreview>("/api/orders/preview", {
      method: "POST",
      body: JSON.stringify({ reconfirmHighValue, ...(restaurantId ? { restaurantId } : {}) }),
    }),

  placeOrder: (confirmationId: string, reconfirmHighValue = false) =>
    request<{ order: OrderRecord }>("/api/orders", { method: "POST", body: JSON.stringify({ confirmationId, reconfirmHighValue }) }),

  orders: () => request<{ count: number; orders: OrderRecord[] }>("/api/orders"),

  cancelOrder: (orderId: string) =>
    request<{ order: OrderRecord }>(`/api/orders/${encodeURIComponent(orderId)}/cancel`, { method: "POST" }),

  contextSuggestions: () => request<ContextSuggestion>("/api/context/suggestions"),

  createGroup: (city: string, restaurantId?: string, mode: GroupMode = "LOCKED") =>
    request<{ group: GroupOrder; share_path: string }>("/api/groups", {
      method: "POST",
      body: JSON.stringify({ city, restaurantId, mode }),
    }),

  getGroup: (shareCode: string, restaurantId?: string) => {
    const qs = restaurantId ? `?restaurantId=${encodeURIComponent(restaurantId)}` : "";
    return request<{ group: GroupOrder }>(`/api/groups/${encodeURIComponent(shareCode)}${qs}`);
  },

  joinGroup: (shareCode: string, payload: { displayName: string; diet: UserDiet; allergens: string[] }) =>
    request<{ group: GroupOrder }>(`/api/groups/${encodeURIComponent(shareCode)}/join`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  setGroupItem: (shareCode: string, payload: { memberId: string; dishId: string; quantity: number }) =>
    request<{ group: GroupOrder }>(`/api/groups/${encodeURIComponent(shareCode)}/items`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  checkoutGroup: (shareCode: string) =>
    request<{ group: GroupOrder; cart: Cart }>(`/api/groups/${encodeURIComponent(shareCode)}/checkout`, {
      method: "POST",
    }),

  placeAllGroup: (shareCode: string) =>
    request<{ group: GroupOrder; orders: OrderRecord[] }>(`/api/groups/${encodeURIComponent(shareCode)}/place-all`, {
      method: "POST",
    }),

  switchGroupRestaurant: (shareCode: string, payload: { restaurantId: string; keepExisting: boolean }) =>
    request<{ group: GroupOrder }>(`/api/groups/${encodeURIComponent(shareCode)}/restaurant`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  async streamAgentChat(
    message: string,
    history: Array<{ role: "user" | "assistant"; content: string }>,
    handlers: {
      onTrace: (trace: AgentToolTrace) => void;
      onText: (chunk: string) => void;
      onDone: (payload: { reply: string; traces: AgentToolTrace[]; totalLatencyMs: number }) => void;
      onError: (msg: string) => void;
    },
  ) {
    const token = getToken();
    const res = await fetch(`${BASE}/api/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ message, history }),
    });
    if (!res.ok || !res.body) {
      handlers.onError(`Agent request failed (${res.status})`);
      return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let sawTerminal = false;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split("\n\n");
      buffer = blocks.pop() ?? "";

      for (const block of blocks) {
        const lines = block.split("\n");
        let event = "message";
        let dataLine = "";
        for (const line of lines) {
          if (line.startsWith("event:")) event = line.slice(6).trim();
          if (line.startsWith("data:")) dataLine += line.slice(5).trim();
        }
        if (!dataLine) continue;
        try {
          const parsed = JSON.parse(dataLine);
          if (event === "trace") handlers.onTrace(parsed);
          else if (event === "text") handlers.onText(parsed.chunk ?? "");
          else if (event === "done") {
            sawTerminal = true;
            handlers.onDone(parsed);
          } else if (event === "error") {
            sawTerminal = true;
            handlers.onError(parsed.message ?? "Error");
          }
        } catch {
          // ignore heartbeat
        }
      }
    }

    if (!sawTerminal) {
      handlers.onError("Connection closed before Genie finished replying.");
    }
  },

  streamOrder(
    orderId: string,
    onEvent: (event: string, data: { order_id?: string; status?: string; eta_mins?: number; timestamp?: string }) => void,
  ): () => void {
    const controller = new AbortController();
    const token = getToken();

    void (async () => {
      try {
        const res = await fetch(`${BASE}/api/orders/${encodeURIComponent(orderId)}/stream`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          signal: controller.signal,
        });
        if (!res.ok || !res.body) return;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const blocks = buffer.split("\n\n");
          buffer = blocks.pop() ?? "";
          for (const block of blocks) {
            let event = "message";
            let dataLine = "";
            for (const line of block.split("\n")) {
              if (line.startsWith("event:")) event = line.slice(6).trim();
              if (line.startsWith("data:")) dataLine += line.slice(5).trim();
            }
            if (!dataLine) continue;
            try {
              onEvent(event, JSON.parse(dataLine));
            } catch {
              // ignore heartbeat
            }
          }
        }
      } catch {
        // aborted on unmount
      }
    })();

    return () => controller.abort();
  },
};
