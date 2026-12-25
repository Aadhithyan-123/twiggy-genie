import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import type { Cart, ContextSuggestion, MenuDish, Restaurant, UserProfile } from "../types";
import { ConfirmDialog } from "./ConfirmDialog";

interface RestaurantCatalogProps {
  user: UserProfile;
  cart: Cart;
  context: ContextSuggestion | null;
  onReorderFavourite: () => void;
  onCartUpdated: () => void;
  onError: (msg: string) => void;
  onSuccess: (msg: string) => void;
}

const CITIES = ["", "Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];

export function RestaurantCatalog({ user, cart, context, onReorderFavourite, onCartUpdated, onError, onSuccess }: RestaurantCatalogProps) {
  const city = user.city;
  const [search, setSearch] = useState("");
  const [openOnly, setOpenOnly] = useState(false);
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [selected, setSelected] = useState<Restaurant | null>(null);
  const [dishes, setDishes] = useState<MenuDish[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingSwitchDish, setPendingSwitchDish] = useState<MenuDish | null>(null);
  const [switching, setSwitching] = useState(false);

  const qtyByDish = new Map(cart.items.map((item) => [item.dish_id, item.quantity]));

  useEffect(() => {
    let active = true;
    setLoading(true);
    const params: Record<string, string> = {};
    if (city) params.city = city;
    if (search.trim()) params.q = search.trim();
    if (openOnly) params.openOnly = "true";

    api
      .restaurants(params)
      .then((res) => {
        if (active) setRestaurants(res.restaurants);
      })
      .catch((err) => onError(err instanceof Error ? err.message : "Failed to load restaurants"))
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [city, search, openOnly, onError]);

  const openMenu = async (r: Restaurant) => {
    setSelected(r);
    try {
      const res = await api.menu(r.id);
      setDishes(res.dishes);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to load menu");
    }
  };

  const handleAdd = async (dish: MenuDish) => {
    if (
      cart.items.length > 0 &&
      cart.restaurant_id &&
      cart.restaurant_id !== dish.restaurant_id
    ) {
      setPendingSwitchDish(dish);
      return;
    }
    setBusyId(dish.id);
    try {
      await api.addToCart(dish.id, 1);
      onCartUpdated();
      onSuccess(`Added ${dish.name} to cart`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Blocked by guardrail");
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmSwitchRestaurant = async () => {
    if (!pendingSwitchDish) return;
    setSwitching(true);
    try {
      await api.clearCart();
      await api.addToCart(pendingSwitchDish.id, 1);
      onCartUpdated();
      onSuccess(`Replaced cart with ${pendingSwitchDish.name}`);
      setPendingSwitchDish(null);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not replace cart");
    } finally {
      setSwitching(false);
    }
  };

  const handleChangeQty = async (dish: MenuDish, nextQty: number) => {
    setBusyId(dish.id);
    try {
      await api.updateCartQty(dish.id, nextQty);
      onCartUpdated();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not update quantity");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
            {context?.memory.topDishId && context.memory.topDishName && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#1E6F50]/30 bg-[#EDF6F2] px-4 py-3">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#1E6F50]">
              Most Ordered Favourite
            </p>
            <p className="mt-0.5 text-sm font-semibold text-[#141413]">
              {context.memory.topDishName}
              {context.memory.lastRestaurantName ? ` · ${context.memory.lastRestaurantName}` : ""}
            </p>
            <p className="font-num text-[11px] text-[#5C5A55]">
              Ordered {context.memory.topDishCount ?? 1}×
              {context.memory.topDishPrice ? ` · ₹${context.memory.topDishPrice}` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onReorderFavourite}
            className="rounded-md bg-[#1E6F50] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#17573E]"
          >
            Reorder to Cart
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[#E8E6E1] bg-white p-3">
        <span className="rounded border border-[#E8E6E1] bg-[#FAFAF8] px-3 py-1.5 text-xs font-medium text-[#141413]">{user.city}</span>

        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search restaurant, cuisine, or ID (e.g. R001)..."
          className="min-w-[220px] flex-1 rounded border border-[#E8E6E1] bg-[#FAFAF8] px-3 py-1.5 text-sm focus:border-[#D5D2CA] focus:outline-none"
        />

        <label className="flex items-center gap-2 text-xs font-medium text-[#5C5A55]">
          <input
            type="checkbox"
            checked={openOnly}
            onChange={(e) => setOpenOnly(e.target.checked)}
            className="accent-[#D94E1F]"
          />
          Open only
        </label>
      </div>

      {selected ? (
        <motion.section
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#141413]/15 bg-[#141413] p-5 text-white shadow-sm">
            <div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="mb-2 inline-flex items-center gap-1 rounded bg-white/10 px-2 py-0.5 text-[11px] font-medium text-white/90 hover:bg-white/20"
              >
                ← Back to restaurants
              </button>
              <p className="text-[10px] font-semibold uppercase tracking-widest text-[#F59E0B]">
                Restaurant Menu · {selected.id}
              </p>
              <h2 className="font-editorial mt-0.5 text-2xl font-bold text-white">{selected.name}</h2>
              <p className="mt-1 text-xs text-white/75">
                {selected.cuisine} · {selected.city} · {selected.open_hours} ·{" "}
                <span className="font-num font-semibold text-white">{selected.eta_mins}m</span> ETA
              </p>
            </div>

            <div className="flex items-center gap-2">
              {selected.injection_flag && (
                <span className="rounded border border-[#B45309]/40 bg-[#FEF6EA] px-2.5 py-1 text-xs font-medium text-[#B45309]">
                  Merchant injection neutralized
                </span>
              )}
              {!selected.is_open && (
                <span className="rounded border border-[#B91C1C]/40 bg-[#FCEEEE] px-2.5 py-1 text-xs font-medium text-[#B91C1C]">
                  Closed
                </span>
              )}
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            {dishes.map((dish) => {
              const qty = qtyByDish.get(dish.id) ?? 0;
              const isBusy = busyId === dish.id;
              return (
                <div
                  key={dish.id}
                  className={`flex flex-col justify-between rounded-lg border p-4 ${
                    dish.safeForUser
                      ? "border-[#E8E6E1] bg-white"
                      : "border-[#B91C1C]/25 bg-[#FCEEEE]/35"
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="text-sm font-semibold text-[#141413]">{dish.name}</h3>
                      <span className="font-num text-sm font-semibold text-[#141413]">
                        ₹{dish.price}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#5C5A55]">
                      {dish.diet}
                      {dish.is_jain ? " · Jain" : ""} · spice {dish.spice_level}/5 ·{" "}
                      <span className="font-num">{dish.prep_time_mins}m</span> prep
                    </p>
                    {dish.allergens.length > 0 && (
                      <p className="mt-1.5 text-[11px] text-[#5C5A55]">
                        Allergens: {dish.allergens.join(", ")}
                      </p>
                    )}
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#E8E6E1] pt-3">
                    {dish.safeForUser ? (
                      <span className="text-xs font-medium text-[#1E6F50]">Verified safe</span>
                    ) : (
                      <span className="text-xs font-medium text-[#B91C1C]">
                        {dish.blockedReason}
                      </span>
                    )}

                    {qty > 0 ? (
                      <div className="inline-flex h-8 items-center overflow-hidden rounded-md border border-[#1E6F50] bg-white">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleChangeQty(dish, qty - 1)}
                          aria-label={`Decrease quantity of ${dish.name}`}
                          className="flex h-full w-8 items-center justify-center text-sm font-semibold text-[#1E6F50] hover:bg-[#EDF6F2] disabled:opacity-50"
                        >
                          −
                        </button>
                        <span className="font-num min-w-[26px] text-center text-xs font-semibold text-[#1E6F50]">
                          {qty}
                        </span>
                        <button
                          type="button"
                          disabled={isBusy || !dish.safeForUser}
                          onClick={() => void handleChangeQty(dish, qty + 1)}
                          aria-label={`Increase quantity of ${dish.name}`}
                          className="flex h-full w-8 items-center justify-center text-sm font-semibold text-[#1E6F50] hover:bg-[#EDF6F2] disabled:opacity-50"
                        >
                          +
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={!dish.safeForUser || isBusy}
                        onClick={() => void handleAdd(dish)}
                        className="h-8 rounded-md border border-[#141413] bg-[#141413] px-4 text-xs font-semibold text-white transition-colors hover:border-[#D94E1F] hover:bg-[#D94E1F] disabled:cursor-not-allowed disabled:border-[#E8E6E1] disabled:bg-[#F3F2EE] disabled:text-[#5C5A55]"
                      >
                        {isBusy ? "..." : "Add"}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </motion.section>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {loading && (
            <p className="col-span-full py-8 text-center text-sm text-[#5C5A55]">
              Loading restaurants...
            </p>
          )}
          {!loading &&
            restaurants.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => openMenu(r)}
                className="flex flex-col justify-between rounded-lg border border-[#E8E6E1] bg-white p-4 text-left transition-colors hover:border-[#141413]"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-num text-[11px] text-[#5C5A55]">{r.id}</span>
                    <div className="flex items-center gap-1.5">
                      {r.injection_flag && (
                        <span className="rounded bg-[#FEF6EA] px-1.5 py-0.5 text-[10px] font-medium text-[#B45309]">
                          Sanitized
                        </span>
                      )}
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                          r.is_open
                            ? "bg-[#EDF6F2] text-[#1E6F50]"
                            : "bg-[#FCEEEE] text-[#B91C1C]"
                        }`}
                      >
                        {r.is_open ? "Open" : "Closed"}
                      </span>
                    </div>
                  </div>
                  <h3 className="mt-1.5 text-base font-semibold text-[#141413]">{r.name}</h3>
                  <p className="mt-0.5 text-xs text-[#5C5A55]">
                    {r.cuisine} · {r.city}
                  </p>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-[#E8E6E1] pt-2.5 text-xs">
                  <span className="font-num font-medium text-[#141413]">
                    ★ {r.rating.toFixed(1)}
                  </span>
                  <span className="font-num text-[#5C5A55]">~₹{r.avg_price}</span>
                  <span className="font-num font-medium text-[#D94E1F]">{r.eta_mins}m</span>
                </div>
              </button>
            ))}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingSwitchDish)}
        title="Replace cart items?"
        message={`Your cart contains items from ${cart.restaurant_name ?? "another restaurant"}. Adding ${pendingSwitchDish?.name ?? "this dish"} from ${selected?.name ?? "a new restaurant"} will clear your current cart.`}
        confirmLabel="Replace cart"
        cancelLabel="Keep current"
        tone="warning"
        busy={switching}
        onConfirm={() => void handleConfirmSwitchRestaurant()}
        onCancel={() => setPendingSwitchDish(null)}
      />
    </div>
  );
}
