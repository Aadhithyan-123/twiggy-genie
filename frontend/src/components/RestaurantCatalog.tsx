import { motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { api } from "../lib/api";
import type { Cart, ContextSuggestion, MenuDish, Restaurant, UserProfile } from "../types";

interface RestaurantCatalogProps {
  user: UserProfile;
  cart: Cart;
  context: ContextSuggestion | null;
  onReorderFavourite: () => void;
  onCartUpdated: () => void;
  onError: (msg: string) => void;
  onSuccess: (msg: string) => void;
}

const DATASET_ALLERGENS = [
  "peanut",
  "dairy",
  "tree_nut",
  "gluten",
  "soy",
  "egg",
  "shellfish",
  "sesame",
];

function getDietStyle(diet: string, isJain: boolean): { bar: string; badge: string; label: string } {
  if (isJain) {
    return { bar: "border-l-4 border-l-[#0F766E]", badge: "bg-[#CCFBF1] text-[#0F766E]", label: "Jain" };
  }
  if (diet === "veg") {
    return { bar: "border-l-4 border-l-[#15803D]", badge: "bg-[#DCFCE7] text-[#15803D]", label: "Veg" };
  }
  if (diet === "egg" || diet === "eggetarian") {
    return { bar: "border-l-4 border-l-[#D97706]", badge: "bg-[#FEF3C7] text-[#D97706]", label: "Egg" };
  }
  return { bar: "border-l-4 border-l-[#DC2626]", badge: "bg-[#FEE2E2] text-[#DC2626]", label: "Non-Veg" };
}

export function RestaurantCatalog({
  user,
  cart,
  context,
  onReorderFavourite,
  onCartUpdated,
  onError,
  onSuccess,
}: RestaurantCatalogProps) {
  const city = user.city;

  // Restaurant list filters
  const [search, setSearch] = useState("");
  const [openOnly, setOpenOnly] = useState(false);
  const [restMaxPrice, setRestMaxPrice] = useState("");
  const [restMinRating, setRestMinRating] = useState("");
  const [restExcludedAllergens, setRestExcludedAllergens] = useState<string[]>([]);
  const [restShowCustomAllergen, setRestShowCustomAllergen] = useState(false);
  const [restCustomAllergenInput, setRestCustomAllergenInput] = useState("");
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [loading, setLoading] = useState(false);

  // Selected restaurant menu & dish filters
  const [selected, setSelected] = useState<Restaurant | null>(null);
  const [dishes, setDishes] = useState<MenuDish[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [dishSearch, setDishSearch] = useState("");
  const [dishDiet, setDishDiet] = useState<"all" | "veg" | "jain" | "egg" | "nonveg">("all");
  const [dishMaxPrice, setDishMaxPrice] = useState("");
  const [dishSafeOnly, setDishSafeOnly] = useState(false);
  const [dishSort, setDishSort] = useState<"default" | "price_asc" | "price_desc" | "prep_asc">("default");
  const [dishExcludedAllergens, setDishExcludedAllergens] = useState<string[]>([]);
  const [dishShowCustomAllergen, setDishShowCustomAllergen] = useState(false);
  const [dishCustomAllergenInput, setDishCustomAllergenInput] = useState("");

  const addCustomAllergens = (
    raw: string,
    setter: (fn: (prev: string[]) => string[]) => void,
    clearInput: (v: string) => void,
    hide: (v: boolean) => void,
  ) => {
    const items = raw
      .split(",")
      .map((s) => s.trim().toLowerCase().replace(/\s+/g, "_"))
      .filter((s) => s.length > 0);
    if (items.length === 0) return;
    setter((prev) => {
      const next = [...prev];
      for (const it of items) {
        if (!next.includes(it)) next.push(it);
      }
      return next;
    });
    clearInput("");
    hide(false);
  };

  const qtyByDish = new Map(cart.items.map((item) => [item.dish_id, item.quantity]));

  useEffect(() => {
    let active = true;
    setLoading(true);
    const params: Record<string, string> = {};
    if (city) params.city = city;
    if (search.trim()) params.q = search.trim();
    if (openOnly) params.openOnly = "true";
    if (restMaxPrice) params.maxPrice = restMaxPrice;
    if (restMinRating) params.minRating = restMinRating;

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
  }, [city, search, openOnly, restMaxPrice, restMinRating, onError]);

  const openMenu = async (r: Restaurant) => {
    setSelected(r);
    setDishSearch("");
    setDishDiet("all");
    setDishMaxPrice("");
    setDishSafeOnly(false);
    setDishSort("default");
    setDishExcludedAllergens([]);
    setDishShowCustomAllergen(false);
    setDishCustomAllergenInput("");
    try {
      const res = await api.menu(r.id);
      setDishes(res.dishes);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to load menu");
    }
  };

  const handleAdd = async (dish: MenuDish) => {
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

  const filteredDishes = useMemo(() => {
    const q = dishSearch.trim().toLowerCase();
    const maxP = dishMaxPrice ? Number(dishMaxPrice) : null;

    let out = dishes.filter((d) => {
      if (q && !d.name.toLowerCase().includes(q)) return false;
      if (dishSafeOnly && !d.safeForUser) return false;
      if (maxP !== null && d.price > maxP) return false;
      if (dishDiet === "veg" && d.diet !== "veg") return false;
      if (dishDiet === "jain" && !d.is_jain) return false;
      if (dishDiet === "egg" && d.diet !== "egg") return false;
      if (dishDiet === "nonveg" && d.diet !== "nonveg") return false;
      if (dishExcludedAllergens.length > 0) {
        const lowerAlg = d.allergens.map((a) => a.toLowerCase());
        const lowerName = d.name.toLowerCase();
        if (
          dishExcludedAllergens.some((ex) => {
            const token = ex.toLowerCase();
            const spaceToken = token.replace(/_/g, " ");
            return (
              lowerAlg.some((a) => a === token || a.includes(token) || a.includes(spaceToken)) ||
              lowerName.includes(spaceToken)
            );
          })
        ) {
          return false;
        }
      }
      return true;
    });

    if (dishSort === "price_asc") out = [...out].sort((a, b) => a.price - b.price);
    else if (dishSort === "price_desc") out = [...out].sort((a, b) => b.price - a.price);
    else if (dishSort === "prep_asc") out = [...out].sort((a, b) => a.prep_time_mins - b.prep_time_mins);

    return out;
  }, [dishes, dishSearch, dishDiet, dishMaxPrice, dishSafeOnly, dishSort, dishExcludedAllergens]);

  const hasRestFilters = Boolean(openOnly || restMaxPrice || restMinRating || restExcludedAllergens.length > 0);
  const hasDishFilters = Boolean(
    dishSearch.trim() || dishDiet !== "all" || dishMaxPrice || dishSafeOnly || dishSort !== "default" || dishExcludedAllergens.length > 0,
  );

  return (
    <div className="space-y-6">
      {context?.memory.topDishId && context.memory.topDishName && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#1E6F50]/30 bg-[#EDF6F2] px-4 py-3">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#1E6F50]">
              {context.memory.orderCount === 0
                ? `Most Ordered in ${user.city} Favourite`
                : context.memory.orderCount === 1
                  ? "Your Recent Order"
                  : "Most Frequently Ordered"}
            </p>
            <p className="mt-0.5 text-sm font-semibold text-[#141413]">
              {context.memory.topDishName}
              {context.memory.lastRestaurantName ? ` · ${context.memory.lastRestaurantName}` : ""}
            </p>
            <p className="font-num text-[11px] text-[#5C5A55]">
              {context.memory.orderCount > 0 ? `Ordered ${context.memory.topDishCount ?? 1}×` : "Top-rated pick"}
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

      {/* Restaurant search + Open / Price / Rating / Allergen filters */}
      <div className="space-y-2.5 rounded-lg border border-[#E8E6E1] bg-white p-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="rounded border border-[#E8E6E1] bg-[#FAFAF8] px-3 py-1.5 text-xs font-medium text-[#141413]">
            {user.city}
          </span>

          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search restaurant, cuisine, or ID (e.g. R001)..."
            className="min-w-[200px] flex-1 rounded border border-[#E8E6E1] bg-[#FAFAF8] px-3 py-1.5 text-sm focus:border-[#D5D2CA] focus:outline-none"
          />

          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-[#E8E6E1] bg-[#FAFAF8] px-2.5 py-1.5 text-xs font-medium text-[#141413]">
            <input
              type="checkbox"
              checked={openOnly}
              onChange={(e) => setOpenOnly(e.target.checked)}
              className="accent-[#1E6F50]"
            />
            Open only
          </label>

          <select
            value={restMaxPrice}
            onChange={(e) => setRestMaxPrice(e.target.value)}
            aria-label="Max price filter"
            className="rounded border border-[#E8E6E1] bg-[#FAFAF8] px-2.5 py-1.5 text-xs font-medium text-[#141413]"
          >
            <option value="">Any price</option>
            <option value="200">Under ₹200</option>
            <option value="300">Under ₹300</option>
            <option value="500">Under ₹500</option>
            <option value="800">Under ₹800</option>
          </select>

          <select
            value={restMinRating}
            onChange={(e) => setRestMinRating(e.target.value)}
            aria-label="Minimum rating filter"
            className="rounded border border-[#E8E6E1] bg-[#FAFAF8] px-2.5 py-1.5 text-xs font-medium text-[#141413]"
          >
            <option value="">Any rating</option>
            <option value="4.0">★ 4.0+</option>
            <option value="4.5">★ 4.5+</option>
          </select>

          <select
            value=""
            onChange={(e) => {
              const v = e.target.value;
              if (v === "__other__") {
                setRestShowCustomAllergen(true);
                return;
              }
              if (v && !restExcludedAllergens.includes(v)) {
                setRestExcludedAllergens((prev) => [...prev, v]);
              }
            }}
            aria-label="Exclude allergen filter"
            className="rounded border border-[#E8E6E1] bg-[#FAFAF8] px-2.5 py-1.5 text-xs font-medium text-[#141413]"
          >
            <option value="">Exclude allergen...</option>
            {DATASET_ALLERGENS.map((a) => (
              <option key={a} value={a} disabled={restExcludedAllergens.includes(a)}>
                No {a.replace("_", " ")}
              </option>
            ))}
            <option value="__other__">Others (custom)...</option>
          </select>

          {hasRestFilters && (
            <button
              type="button"
              onClick={() => {
                setOpenOnly(false);
                setRestMaxPrice("");
                setRestMinRating("");
                setRestExcludedAllergens([]);
                setRestShowCustomAllergen(false);
                setRestCustomAllergenInput("");
              }}
              className="rounded border border-[#E8E6E1] px-2.5 py-1.5 text-xs font-medium text-[#5C5A55] hover:text-[#141413]"
            >
              Reset
            </button>
          )}
        </div>

        {restShowCustomAllergen && (
          <div className="flex flex-wrap items-center gap-2 rounded border border-[#E8E6E1] bg-[#FAFAF8] px-2.5 py-2">
            <input
              value={restCustomAllergenInput}
              onChange={(e) => setRestCustomAllergenInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addCustomAllergens(
                    restCustomAllergenInput,
                    setRestExcludedAllergens,
                    setRestCustomAllergenInput,
                    setRestShowCustomAllergen,
                  );
                }
              }}
              placeholder="Custom allergen(s), comma-separated (e.g. mustard, coconut)"
              className="min-w-[220px] flex-1 rounded border border-[#E8E6E1] bg-white px-2.5 py-1 text-xs focus:border-[#D5D2CA] focus:outline-none"
            />
            <button
              type="button"
              onClick={() =>
                addCustomAllergens(
                  restCustomAllergenInput,
                  setRestExcludedAllergens,
                  setRestCustomAllergenInput,
                  setRestShowCustomAllergen,
                )
              }
              className="rounded bg-[#141413] px-3 py-1 text-xs font-medium text-white hover:bg-[#D94E1F]"
            >
              Add
            </button>
            <button
              type="button"
              onClick={() => {
                setRestShowCustomAllergen(false);
                setRestCustomAllergenInput("");
              }}
              className="rounded border border-[#E8E6E1] bg-white px-2.5 py-1 text-xs text-[#5C5A55] hover:text-[#141413]"
            >
              Cancel
            </button>
          </div>
        )}

        {restExcludedAllergens.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-[#5C5A55]">Hiding allergens (applied inside menus):</span>
            {restExcludedAllergens.map((a) => (
              <span
                key={a}
                className="inline-flex items-center gap-1 rounded-full border border-[#B91C1C]/30 bg-[#FCEEEE] px-2 py-0.5 font-medium text-[#B91C1C]"
              >
                No {a.replace("_", " ")}
                <button
                  type="button"
                  onClick={() => setRestExcludedAllergens((prev) => prev.filter((x) => x !== a))}
                  className="font-bold hover:text-[#7F1D1D]"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {selected ? (
        <motion.section
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E8E6E1] bg-white p-5 shadow-sm">
            <div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="mb-2 inline-flex items-center gap-1 rounded border border-[#E8E6E1] bg-[#FAFAF8] px-2.5 py-1 text-[11px] font-medium text-[#141413] hover:bg-[#F3F2EE]"
              >
                ← Back to restaurants
              </button>
              <p className="text-[10px] font-semibold uppercase tracking-widest text-[#1E6F50]">
                Restaurant Menu · {selected.id}
              </p>
              <h2 className="font-editorial mt-0.5 text-2xl font-bold text-[#141413]">
                {selected.name}
              </h2>
              <p className="mt-1 text-xs text-[#5C5A55]">
                {selected.cuisine} · {selected.city} · {selected.open_hours} ·{" "}
                <span className="font-num font-semibold text-[#141413]">{selected.eta_mins}m</span> ETA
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

          {/* Inside-restaurant menu filters */}
          <div className="space-y-2.5 rounded-lg border border-[#E8E6E1] bg-white p-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={dishSearch}
                onChange={(e) => setDishSearch(e.target.value)}
                placeholder="Filter dishes in this menu..."
                className="min-w-[180px] flex-1 rounded border border-[#E8E6E1] bg-[#FAFAF8] px-3 py-1.5 text-xs focus:border-[#D5D2CA] focus:outline-none"
              />

              <select
                value={dishMaxPrice}
                onChange={(e) => setDishMaxPrice(e.target.value)}
                className="rounded border border-[#E8E6E1] bg-[#FAFAF8] px-2.5 py-1.5 text-xs font-medium text-[#141413]"
              >
                <option value="">Any price</option>
                <option value="150">Under ₹150</option>
                <option value="250">Under ₹250</option>
                <option value="400">Under ₹400</option>
                <option value="600">Under ₹600</option>
              </select>

              <select
                value=""
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === "__other__") {
                    setDishShowCustomAllergen(true);
                    return;
                  }
                  if (v && !dishExcludedAllergens.includes(v)) {
                    setDishExcludedAllergens((prev) => [...prev, v]);
                  }
                }}
                className="rounded border border-[#E8E6E1] bg-[#FAFAF8] px-2.5 py-1.5 text-xs font-medium text-[#141413]"
              >
                <option value="">Hide allergen...</option>
                {DATASET_ALLERGENS.map((a) => (
                  <option key={a} value={a} disabled={dishExcludedAllergens.includes(a)}>
                    No {a.replace("_", " ")}
                  </option>
                ))}
                <option value="__other__">Others (custom)...</option>
              </select>

              <select
                value={dishSort}
                onChange={(e) => setDishSort(e.target.value as typeof dishSort)}
                className="rounded border border-[#E8E6E1] bg-[#FAFAF8] px-2.5 py-1.5 text-xs font-medium text-[#141413]"
              >
                <option value="default">Sort: Default</option>
                <option value="price_asc">Price: Low → High</option>
                <option value="price_desc">Price: High → Low</option>
                <option value="prep_asc">Fastest prep</option>
              </select>

              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-[#E8E6E1] bg-[#FAFAF8] px-2.5 py-1.5 text-xs font-medium text-[#141413]">
                <input
                  type="checkbox"
                  checked={dishSafeOnly}
                  onChange={(e) => setDishSafeOnly(e.target.checked)}
                  className="accent-[#1E6F50]"
                />
                Safe only
              </label>

              {hasDishFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setDishSearch("");
                    setDishDiet("all");
                    setDishMaxPrice("");
                    setDishSafeOnly(false);
                    setDishSort("default");
                    setDishExcludedAllergens([]);
                    setDishShowCustomAllergen(false);
                    setDishCustomAllergenInput("");
                  }}
                  className="rounded border border-[#E8E6E1] px-2.5 py-1.5 text-xs font-medium text-[#5C5A55] hover:text-[#141413]"
                >
                  Reset
                </button>
              )}
            </div>

            {dishShowCustomAllergen && (
              <div className="flex flex-wrap items-center gap-2 rounded border border-[#E8E6E1] bg-[#FAFAF8] px-2.5 py-2">
                <input
                  value={dishCustomAllergenInput}
                  onChange={(e) => setDishCustomAllergenInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addCustomAllergens(
                        dishCustomAllergenInput,
                        setDishExcludedAllergens,
                        setDishCustomAllergenInput,
                        setDishShowCustomAllergen,
                      );
                    }
                  }}
                  placeholder="Custom allergen(s), comma-separated (e.g. mustard, coconut)"
                  className="min-w-[220px] flex-1 rounded border border-[#E8E6E1] bg-white px-2.5 py-1 text-xs focus:border-[#D5D2CA] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() =>
                    addCustomAllergens(
                      dishCustomAllergenInput,
                      setDishExcludedAllergens,
                      setDishCustomAllergenInput,
                      setDishShowCustomAllergen,
                    )
                  }
                  className="rounded bg-[#141413] px-3 py-1 text-xs font-medium text-white hover:bg-[#D94E1F]"
                >
                  Add
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDishShowCustomAllergen(false);
                    setDishCustomAllergenInput("");
                  }}
                  className="rounded border border-[#E8E6E1] bg-white px-2.5 py-1 text-xs text-[#5C5A55] hover:text-[#141413]"
                >
                  Cancel
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {(["all", "veg", "jain", "egg", "nonveg"] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDishDiet(d)}
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                      dishDiet === d
                        ? "border-[#141413] bg-[#141413] text-white"
                        : "border-[#E8E6E1] bg-[#FAFAF8] text-[#5C5A55] hover:text-[#141413]"
                    }`}
                  >
                    {d === "all" ? "All" : d === "nonveg" ? "Non-Veg" : d === "egg" ? "Egg" : d === "jain" ? "Jain" : "Veg"}
                  </button>
                ))}
                {dishExcludedAllergens.map((a) => (
                  <span
                    key={a}
                    className="inline-flex items-center gap-1 rounded-full border border-[#B91C1C]/30 bg-[#FCEEEE] px-2 py-0.5 text-[11px] font-medium text-[#B91C1C]"
                  >
                    No {a.replace("_", " ")}
                    <button
                      type="button"
                      onClick={() => setDishExcludedAllergens((prev) => prev.filter((x) => x !== a))}
                      className="font-bold hover:text-[#7F1D1D]"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
              <span className="text-[11px] text-[#5C5A55]">
                Showing {filteredDishes.length} of {dishes.length} dishes
              </span>
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            {filteredDishes.map((dish) => {
              const qty = qtyByDish.get(dish.id) ?? 0;
              const isBusy = busyId === dish.id;
              const ds = getDietStyle(dish.diet, dish.is_jain);
              return (
                <div
                  key={dish.id}
                  className={`flex flex-col justify-between rounded-lg border p-4 ${ds.bar} ${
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
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#5C5A55]">
                      <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${ds.badge}`}>
                        {ds.label}
                      </span>
                      <span>spice {dish.spice_level}/5</span>
                      <span className="font-num">· {dish.prep_time_mins}m prep</span>
                    </div>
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

          {filteredDishes.length === 0 && (
            <div className="rounded-lg border border-[#E8E6E1] bg-white p-8 text-center text-xs text-[#5C5A55]">
              No dishes match your current menu filters.
            </div>
          )}
        </motion.section>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {loading && (
            <div className="col-span-full py-10 text-center text-sm text-[#5C5A55]">
              Loading restaurants...
            </div>
          )}
          {!loading && restaurants.length === 0 && (
            <div className="col-span-full rounded-lg border border-[#E8E6E1] bg-white p-10 text-center text-sm text-[#5C5A55]">
              No restaurants matched your filters.
            </div>
          )}
          {!loading &&
            restaurants.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => {
                  void openMenu(r).then(() => {
                    if (restExcludedAllergens.length > 0) {
                      setDishExcludedAllergens(restExcludedAllergens);
                    }
                  });
                }}
                className="flex flex-col justify-between rounded-lg border border-[#E8E6E1] bg-white p-4 text-left transition-colors hover:border-[#141413]/40"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[#141413]">{r.name}</h3>
                    <span className="font-num rounded bg-[#FAFAF8] px-1.5 py-0.5 text-[11px] font-medium text-[#141413]">
                      ★ {r.rating}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#5C5A55]">
                    {r.cuisine} · {r.city}
                  </p>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-[#E8E6E1] pt-2.5 text-xs">
                  <span className="font-num text-[#5C5A55]">
                    {r.eta_mins}m · ₹{r.avg_price_for_two} for 2
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                      r.is_open ? "bg-[#EDF6F2] text-[#1E6F50]" : "bg-[#FCEEEE] text-[#B91C1C]"
                    }`}
                  >
                    {r.is_open ? "Open" : "Closed"}
                  </span>
                </div>
              </button>
            ))}
        </div>
      )}
    </div>
  );
}
