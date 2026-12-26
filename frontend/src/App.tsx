import { useCallback, useEffect, useState } from "react";
import { AuthPanel } from "./components/AuthPanel";
import { CartDrawer } from "./components/CartDrawer";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { GenieChat } from "./components/GenieChat";
import { GroupOrderView } from "./components/GroupOrderView";
import { Header, type AppTab } from "./components/Header";
import { OrderTracker } from "./components/OrderTracker";
import { ProfileDrawer } from "./components/ProfileDrawer";
import { RestaurantCatalog } from "./components/RestaurantCatalog";
import { WeatherSuggestionsTab } from "./components/WeatherSuggestionsTab";
import { api, setToken } from "./lib/api";
import type { Cart, ChatMessage, ContextSuggestion, OrderRecord, UserProfile } from "./types";

const EMPTY_CART: Cart = {
  restaurant_id: null,
  restaurant_name: null,
  items: [],
  restaurants: [],
  total_amount: 0,
  other_restaurants_total: 0,
  grand_total_amount: 0,
  item_count: 0,
  eta_mins: null,
  requires_reconfirm: false,
};

interface ToastState {
  type: "error" | "success" | "info";
  message: string;
}

const CHAT_TTL_MS = 60 * 60 * 1000; // 1 hour

function loadChatMessages(userId: string): ChatMessage[] {
  try {
    const raw = sessionStorage.getItem(`twiggy_chat_${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed as ChatMessage[];
    if (parsed && typeof parsed === "object" && Array.isArray(parsed.messages)) {
      if (typeof parsed.savedAt === "number" && Date.now() - parsed.savedAt > CHAT_TTL_MS) {
        sessionStorage.removeItem(`twiggy_chat_${userId}`);
        return [];
      }
      return parsed.messages as ChatMessage[];
    }
    return [];
  } catch {
    return [];
  }
}

function clearChatStorage(userId?: string | null) {
  if (!userId) return;
  try {
    sessionStorage.removeItem(`twiggy_chat_${userId}`);
  } catch {
    // ignore
  }
}

export function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [booting, setBooting] = useState(true);
  const [profileOpen, setProfileOpen] = useState(false);
  const [signOutOpen, setSignOutOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [cartHighlighted, setCartHighlighted] = useState(false);
  const [focusedCartRestId, setFocusedCartRestId] = useState<string | null>(null);
  const [cartPopoverOpen, setCartPopoverOpen] = useState(true);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [tab, setTab] = useState<AppTab>("genie");
  const [cart, setCart] = useState<Cart>(EMPTY_CART);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [context, setContext] = useState<ContextSuggestion | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);

  const shareCodeFromPath = window.location.pathname.startsWith("/group/")
    ? window.location.pathname.split("/group/")[1]?.split("/")[0]
    : undefined;

  const showToast = useCallback((type: ToastState["type"], message: string) => {
    setToast({ type, message });
    setTimeout(() => {
      setToast((curr) => (curr?.message === message ? null : curr));
    }, 4000);
  }, []);

  const showError = useCallback((msg: string) => showToast("error", msg), [showToast]);
  const showSuccess = useCallback((msg: string) => showToast("success", msg), [showToast]);

  const refreshCart = useCallback(() => {
    api.cart().then(setCart).catch(() => {});
  }, []);

  const refreshOrders = useCallback(() => {
    api.orders().then((res) => setOrders(res.orders)).catch(() => {});
  }, []);

  const refreshContext = useCallback(() => {
    api.contextSuggestions().then(setContext).catch(() => {});
  }, []);

  // Load persisted Genie chat history for the signed-in user
  useEffect(() => {
    if (!user) return;
    setChatMessages(loadChatMessages(user.id));
  }, [user?.id]);

  // Persist Genie chat history for 1 hour across tab switches within the session
  useEffect(() => {
    if (!user) return;
    try {
      if (chatMessages.length === 0) {
        sessionStorage.removeItem(`twiggy_chat_${user.id}`);
        return;
      }
      sessionStorage.setItem(
        `twiggy_chat_${user.id}`,
        JSON.stringify({ messages: chatMessages.slice(-50), savedAt: Date.now() }),
      );
    } catch {
      // ignore storage quota errors
    }
  }, [user?.id, chatMessages]);

  const handleCartClick = useCallback(() => {
    // On mobile/tablet (< lg), switch straight to the dedicated Cart tab for clean viewing
    if (window.innerWidth < 1024) {
      setTab("cart");
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    const el = document.getElementById("cart-drawer");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    } else {
      setTab("cart");
    }
    setCartHighlighted(true);
    setTimeout(() => setCartHighlighted(false), 1200);
  }, []);

  const handleAskGenie = useCallback((prompt: string) => {
    setPendingPrompt(prompt);
    setTab("genie");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const handleOrderPlaced = useCallback(
    (orderId?: string) => {
      refreshOrders();
      refreshContext();
      if (orderId) setSelectedOrderId(orderId);
      setTab("orders");
    },
    [refreshOrders, refreshContext],
  );

  // Always reset any stale /group/... URL, clear prior Genie chat on fresh Sign In, and land on Genie Chat
  const handleAuthenticated = useCallback((nextUser: UserProfile) => {
    if (window.location.pathname.startsWith("/group/")) {
      window.history.replaceState({}, "", "/");
    }
    clearChatStorage(nextUser.id);
    setChatMessages([]);
    setPendingPrompt(null);
    setTab("genie");
    setUser(nextUser);
  }, []);

  const handleReorderFavourite = useCallback(async () => {
    const dishId = context?.memory.topDishId;
    if (!dishId) return;
    try {
      await api.addToCart(dishId, 1);
      refreshCart();
      showSuccess(`Added ${context.memory.topDishName ?? "your favourite"} to cart`);
      handleCartClick();
    } catch (err) {
      showError(err instanceof Error ? err.message : "Could not reorder favourite");
    }
  }, [context, refreshCart, showSuccess, showError, handleCartClick]);

  const handleReorderOrder = useCallback(
    async (order: OrderRecord) => {
      try {
        for (const item of order.items_snapshot) {
          if (item.dish_id) {
            await api.addToCart(item.dish_id, item.quantity || 1);
          }
        }
        refreshCart();
        showSuccess(`Loaded order from ${order.restaurant_name ?? order.restaurant_id} into cart`);
        handleCartClick();
      } catch (err) {
        showError(err instanceof Error ? err.message : "Could not reorder previous order");
      }
    },
    [refreshCart, showSuccess, showError, handleCartClick],
  );

  const handleConfirmSignOut = useCallback(async () => {
    setSigningOut(true);
    try {
      await api.logout();
    } catch {
      // Clear local session even if backend session already expired
    } finally {
      if (user) {
        try {
          sessionStorage.removeItem(`twiggy_chat_${user.id}`);
        } catch {
          // ignore
        }
      }
      setToken(null);
      if (window.location.pathname.startsWith("/group/")) {
        window.history.replaceState({}, "", "/");
      }
      setUser(null);
      setCart(EMPTY_CART);
      setOrders([]);
      setChatMessages([]);
      setPendingPrompt(null);
      setSelectedOrderId(null);
      setProfileOpen(false);
      setSignOutOpen(false);
      setSigningOut(false);
      setTab("genie");
    }
  }, [user]);

  useEffect(() => {
    api
      .me()
      .then((res) => {
        setUser(res.user);
        if (window.location.pathname.startsWith("/group/")) {
          setTab("group");
        } else {
          setTab("genie");
        }
      })
      .catch(() => setUser(null))
      .finally(() => setBooting(false));
  }, []);

  useEffect(() => {
    if (!user) return;
    refreshCart();
    refreshOrders();
    refreshContext();
  }, [user, refreshCart, refreshOrders, refreshContext]);

  if (booting) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-[#5C5A55]">
        Loading Twiggy Genie...
      </div>
    );
  }

  if (!user) {
    return <AuthPanel onAuthenticated={handleAuthenticated} />;
  }

  const activeOrders = orders.filter(
    (o) => o.status !== "DELIVERED" && o.status !== "CANCELLED",
  );

  const toastStyle =
    toast?.type === "success"
      ? "border-[#1E6F50]/35 bg-[#EDF6F2] text-[#1E6F50]"
      : toast?.type === "info"
        ? "border-[#E8E6E1] bg-white text-[#141413]"
        : "border-[#B91C1C]/35 bg-[#FCEEEE] text-[#B91C1C]";

  const showBottomDock = tab !== "cart" && (cart.item_count > 0 || activeOrders.length > 0);
  const showDesktopCartSidebar = tab !== "cart";

  return (
    <div className="min-h-screen bg-[#FAFAF8]">
      <Header
        user={user}
        cartCount={cart.item_count}
        activeTab={tab}
        context={context}
        onTabChange={setTab}
        onOpenProfile={() => setProfileOpen(true)}
        onCartClick={handleCartClick}
        onSignOut={() => setSignOutOpen(true)}
      />

      <ProfileDrawer
        user={user}
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        onUpdated={(nextUser) => {
          setUser(nextUser);
          refreshCart();
          refreshContext();
          showSuccess("Profile saved and guardrails updated.");
        }}
        onAccountDeleted={() => {
          if (user) clearChatStorage(user.id);
          setToken(null);
          setUser(null);
          setCart(EMPTY_CART);
          setOrders([]);
          setChatMessages([]);
          setPendingPrompt(null);
          setProfileOpen(false);
          setTab("genie");
        }}
        onSuccess={showSuccess}
        onError={showError}
      />

      {toast && (
        <div className="pointer-events-none fixed left-1/2 top-[76px] z-50 w-[calc(100%-2rem)] max-w-sm -translate-x-1/2">
          <div
            className={`pointer-events-auto flex items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-xs font-medium shadow-lg ${toastStyle}`}
            role="status"
          >
            <span>{toast.message}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="Dismiss notification"
              className="opacity-70 hover:opacity-100"
            >
              ×
            </button>
          </div>
        </div>
      )}

      <main className="mx-auto grid max-w-[1360px] gap-6 px-4 pb-32 pt-5 sm:px-6 sm:pt-6 lg:grid-cols-12">
        <div className={showDesktopCartSidebar ? "lg:col-span-8" : "mx-auto w-full max-w-2xl lg:col-span-12"}>
          {tab === "discover" && (
            <RestaurantCatalog
              user={user}
              cart={cart}
              context={context}
              onReorderFavourite={() => void handleReorderFavourite()}
              onCartUpdated={refreshCart}
              onError={showError}
              onSuccess={showSuccess}
            />
          )}
          {tab === "genie" && (
            <GenieChat
              user={user}
              context={context}
              messages={chatMessages}
              setMessages={setChatMessages}
              pendingPrompt={pendingPrompt}
              onPendingPromptConsumed={() => setPendingPrompt(null)}
              onCartUpdated={refreshCart}
              onOrdersRefresh={refreshOrders}
              onOrderPlaced={(orderId) => handleOrderPlaced(orderId)}
            />
          )}
          {tab === "weather" && (
            <WeatherSuggestionsTab
              user={user}
              cart={cart}
              context={context}
              onRefreshContext={refreshContext}
              onOpenGenie={() => {
                setTab("genie");
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              onCartUpdated={refreshCart}
              onError={showError}
              onSuccess={showSuccess}
            />
          )}
          {tab === "orders" && (
            <OrderTracker
              orders={orders}
              selectedOrderId={selectedOrderId}
              onSelectOrder={setSelectedOrderId}
              onRefresh={refreshOrders}
              onReorder={(order) => void handleReorderOrder(order)}
              onError={showError}
              onSuccess={showSuccess}
            />
          )}
          {tab === "group" && (
            <GroupOrderView
              user={user}
              initialShareCode={shareCodeFromPath}
              onCartUpdated={() => {
                refreshCart();
                handleCartClick();
              }}
              onOrdersPlaced={(created) => {
                refreshOrders();
                refreshContext();
                if (created[0]) setSelectedOrderId(created[0].id);
                setTab("orders");
              }}
              onError={showError}
              onSuccess={showSuccess}
            />
          )}
          {tab === "cart" && (
            <CartDrawer
              cart={cart}
              highlighted={cartHighlighted}
              focusedRestId={focusedCartRestId}
              onFocusRestChange={setFocusedCartRestId}
              onCartUpdated={refreshCart}
              onOrderPlaced={(orderId) => handleOrderPlaced(orderId)}
              onError={showError}
              onSuccess={showSuccess}
            />
          )}
        </div>

        {showDesktopCartSidebar && (
          <div className="hidden lg:col-span-4 lg:block">
            <div className="lg:sticky lg:top-[84px]">
              <CartDrawer
                cart={cart}
                highlighted={cartHighlighted}
                onCartUpdated={refreshCart}
                onOrderPlaced={(orderId) => handleOrderPlaced(orderId)}
                onError={showError}
                onSuccess={showSuccess}
              />
            </div>
          </div>
        )}
      </main>

      {/* Bottom-right floating multi-restaurant Cart popover matching reference design */}
      {showBottomDock && (
        <div className="pointer-events-none fixed inset-x-0 bottom-3 z-40 px-4">
          <div className="mx-auto flex max-w-[1360px] flex-wrap items-end justify-between gap-3">
            {/* Active orders pills on left */}
            <div className="pointer-events-auto flex flex-wrap items-center gap-2">
              {activeOrders.slice(0, 2).map((order) => (
                <button
                  key={order.id}
                  type="button"
                  onClick={() => {
                    setSelectedOrderId(order.id);
                    setTab("orders");
                  }}
                  className="flex min-w-[180px] items-center justify-between gap-2 rounded-xl border border-[#E85D04]/35 bg-white px-3.5 py-2 text-left shadow-lg transition-colors hover:border-[#E85D04]"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[10px] font-semibold uppercase tracking-wider text-[#E85D04]">
                      {order.status.replaceAll("_", " ")}
                    </p>
                    <p className="truncate text-xs font-semibold text-[#141413]">
                      {order.restaurant_name ?? order.restaurant_id}
                    </p>
                  </div>
                  <span className="font-num shrink-0 rounded bg-[#FFF5F1] px-2 py-0.5 text-[11px] font-bold text-[#E85D04]">
                    {order.eta_mins}m
                  </span>
                </button>
              ))}
              {activeOrders.length > 2 && (
                <button
                  type="button"
                  onClick={() => setTab("orders")}
                  className="rounded-xl bg-[#141413] px-3 py-2 text-[11px] font-semibold text-white shadow-lg hover:bg-[#E85D04]"
                >
                  +{activeOrders.length - 2} more
                </button>
              )}
            </div>

            {/* Expandable Your Carts (N) — Latest on Top popover */}
            {cart.item_count > 0 && (
              <div className="pointer-events-auto ml-auto flex w-64 flex-col gap-2">
                {cartPopoverOpen && cart.restaurants.length > 0 && (
                  <div className="overflow-hidden rounded-xl border border-[#E6E2DC] bg-white shadow-xl">
                    <div className="border-b border-[#E6E2DC] bg-[#FAFAF8] px-3 py-2">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-[#5C5A55]">
                        Your Carts ({cart.restaurants.length}) — Latest on Top
                      </p>
                    </div>
                    <div className="max-h-56 divide-y divide-[#E6E2DC]/70 overflow-y-auto">
                      {cart.restaurants.map((g) => (
                        <button
                          key={g.restaurant_id}
                          type="button"
                          onClick={() => {
                            setFocusedCartRestId(g.restaurant_id);
                            setTab("cart");
                            window.scrollTo({ top: 0, behavior: "smooth" });
                          }}
                          className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left transition-colors hover:bg-[#FFF8F4]"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-[#141413]">
                              {g.restaurant_name}
                            </p>
                            <p className="text-[10px] text-[#5C5A55]">
                              {g.item_count} item{g.item_count === 1 ? "" : "s"}
                            </p>
                          </div>
                          <span className="font-num shrink-0 text-xs font-bold text-[#E85D04]">
                            ₹{g.subtotal}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 rounded-xl bg-[#E85D04] px-3.5 py-2.5 text-white shadow-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setTab("cart");
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <p className="truncate text-xs font-bold">
                      {cart.restaurants.length} Restaurant{cart.restaurants.length === 1 ? "" : "s"} in Cart
                    </p>
                    <p className="font-num text-[10px] text-white/90">
                      {cart.item_count} item{cart.item_count === 1 ? "" : "s"} · ₹
                      {cart.grand_total_amount || cart.total_amount}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCartPopoverOpen((prev) => !prev)}
                    className="shrink-0 rounded-md bg-white/20 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-white/30"
                  >
                    {cartPopoverOpen ? "Hide" : "Show"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={signOutOpen}
        title="Sign out of Twiggy Genie?"
        message="Are you sure you want to sign out? Your active session token will be revoked and you will need to log in again."
        confirmLabel="Yes, sign out"
        cancelLabel="Stay signed in"
        tone="danger"
        busy={signingOut}
        onConfirm={() => void handleConfirmSignOut()}
        onCancel={() => setSignOutOpen(false)}
      />
    </div>
  );
}

export default App;
