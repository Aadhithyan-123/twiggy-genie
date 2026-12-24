import { useCallback, useEffect, useState } from "react";
import { AuthPanel } from "./components/AuthPanel";
import { CartDrawer } from "./components/CartDrawer";
import { GenieChat } from "./components/GenieChat";
import { GroupOrderView } from "./components/GroupOrderView";
import { Header } from "./components/Header";
import { OrderTracker } from "./components/OrderTracker";
import { RestaurantCatalog } from "./components/RestaurantCatalog";
import { api, setToken } from "./lib/api";
import type { Cart, ContextSuggestion, OrderRecord, UserProfile } from "./types";

const EMPTY_CART: Cart = {
  restaurant_id: null,
  restaurant_name: null,
  items: [],
  total_amount: 0,
  item_count: 0,
  eta_mins: null,
  requires_reconfirm: false,
};

export function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [booting, setBooting] = useState(true);
  const [tab, setTab] = useState<"discover" | "genie" | "orders" | "group">(() =>
    window.location.pathname.startsWith("/group/") ? "group" : "discover",
  );
  const [cart, setCart] = useState<Cart>(EMPTY_CART);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [context, setContext] = useState<ContextSuggestion | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const shareCodeFromPath = window.location.pathname.startsWith("/group/")
    ? window.location.pathname.split("/group/")[1]?.split("/")[0]
    : undefined;

  const showError = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 4500);
  }, []);

  const refreshCart = useCallback(() => {
    api.cart().then(setCart).catch(() => {});
  }, []);

  const refreshOrders = useCallback(() => {
    api.orders().then((res) => setOrders(res.orders)).catch(() => {});
  }, []);

  useEffect(() => {
    api
      .me()
      .then((res) => setUser(res.user))
      .catch(() => setUser(null))
      .finally(() => setBooting(false));
  }, []);

  useEffect(() => {
    if (!user) return;
    refreshCart();
    refreshOrders();
    api.contextSuggestions().then(setContext).catch(() => {});
  }, [user, refreshCart, refreshOrders]);

  if (booting) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-[#57534E]">
        Loading Twiggy Genie...
      </div>
    );
  }

  if (!user) {
    return <AuthPanel onAuthenticated={setUser} />;
  }

  return (
    <div className="min-h-screen bg-[#FAFAF8]">
      <Header
        user={user}
        cartCount={cart.item_count}
        activeTab={tab}
        context={context}
        onTabChange={setTab}
        onSignOut={() => {
          setToken(null);
          setUser(null);
          setCart(EMPTY_CART);
          setOrders([]);
        }}
      />

      {toast && (
        <div className="mx-auto mt-3 max-w-7xl px-5">
          <div className="rounded border border-[#B91C1C]/35 bg-[#B91C1C]/10 px-4 py-2 text-xs font-medium text-[#B91C1C]">
            {toast}
          </div>
        </div>
      )}

      <main className="mx-auto grid max-w-7xl gap-6 px-5 py-6 lg:grid-cols-12">
        <div className="lg:col-span-9">
          {tab === "discover" && (
            <RestaurantCatalog user={user} onCartUpdated={refreshCart} onError={showError} />
          )}
          {tab === "genie" && (
            <GenieChat
              context={context}
              onCartUpdated={refreshCart}
              onOrderPlaced={() => {
                refreshOrders();
                setTab("orders");
              }}
            />
          )}
          {tab === "orders" && (
            <OrderTracker orders={orders} onRefresh={refreshOrders} onError={showError} />
          )}
          {tab === "group" && (
            <GroupOrderView
              user={user}
              initialShareCode={shareCodeFromPath}
              onError={showError}
            />
          )}
        </div>

        <div className="lg:col-span-3">
          <div className="lg:sticky lg:top-20">
            <CartDrawer
              cart={cart}
              onCartUpdated={refreshCart}
              onOrderPlaced={() => {
                refreshOrders();
                setTab("orders");
              }}
              onError={showError}
            />
          </div>
        </div>
      </main>
    </div>
  );
}

export default App;
