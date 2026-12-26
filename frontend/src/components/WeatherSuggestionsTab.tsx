import { useEffect, useMemo, useState } from "react";
import { api } from "../lib/api";
import type { Cart, ContextSuggestion, MenuDish, Restaurant, UserProfile } from "../types";

interface WeatherSuggestionsTabProps {
  user: UserProfile;
  cart: Cart;
  context: ContextSuggestion | null;
  onRefreshContext: () => void;
  onOpenGenie: () => void;
  onCartUpdated: () => void;
  onError: (msg: string) => void;
  onSuccess: (msg: string) => void;
}

interface PickCard {
  title: string;
  tag: string;
  reason: string;
  keyword: string;
}

function getTimeWindowInfo(): {
  label: string;
  timeStr: string;
  slot: "morning" | "lunch" | "evening" | "dinner" | "late";
} {
  const now = new Date();
  const h = now.getHours();
  const timeStr = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (h >= 5 && h < 11) return { label: "Morning / Breakfast", timeStr, slot: "morning" };
  if (h >= 11 && h < 16) return { label: "Lunch Time", timeStr, slot: "lunch" };
  if (h >= 16 && h < 19) return { label: "Evening Snacks", timeStr, slot: "evening" };
  if (h >= 19 && h < 23) return { label: "Dinner Time", timeStr, slot: "dinner" };
  return { label: "Late Night Cravings", timeStr, slot: "late" };
}

function buildWeatherPicks(
  context: ContextSuggestion | null,
  user: UserProfile,
  slot: "morning" | "lunch" | "evening" | "dinner" | "late",
): { headline: string; summary: string; picks: PickCard[] } {
  const temp = context?.temp_c ?? 26;
  const w = (context?.weather ?? "Clear").toLowerCase();
  const city = context?.city ?? user.city;
  const isRainy = /rain|drizzle|thunder|storm|shower/.test(w);
  const isCold = temp <= 22;
  const isHot = temp >= 30;

  if (isRainy) {
    return {
      headline: "Rainy-day comfort cravings",
      summary: `It's ${context?.weather ?? "rainy"} (${temp}°C) in ${city} — tap any craving to browse open restaurants and add directly to your cart.`,
      picks: [
        { title: "Hot Soups & Chinese", tag: "Rainy Warmth", reason: `Ideal for ${temp}°C wet weather.`, keyword: "Chinese" },
        { title: "South Indian Crispy Bites", tag: "Snack Classic", reason: "Warm crisp dosa & snacks when it's pouring.", keyword: "South Indian" },
        { title: "Steaming Biryani", tag: "Cozy Main", reason: "Spiced rice bowls to keep the evening cozy.", keyword: "Biryani" },
      ],
    };
  }

  if (isCold) {
    return {
      headline: "Chilly weather warmers",
      summary: `It's cool at ${temp}°C in ${city} — tap a card below to browse warm comfort kitchens directly.`,
      picks: [
        { title: "Hot Noodles & Soup", tag: "Warm Starter", reason: `Comforting pick for ${temp}°C chill.`, keyword: "Chinese" },
        { title: "Rich Curries & Naan", tag: "Hearty Meal", reason: "Spiced gravies warm you right up.", keyword: "North Indian" },
        { title: "Hot Dosa & Sambar", tag: "South Classic", reason: "Steaming sambar with crisp dosa.", keyword: "South Indian" },
      ],
    };
  }

  if (isHot) {
    return {
      headline: "Cool & light heat-beaters",
      summary: `It's warm at ${temp}°C in ${city} — light, fresh kitchens to beat the heat.`,
      picks: [
        { title: "South Indian Light Meals", tag: "Cooling", reason: `Easy and light for ${temp}°C weather.`, keyword: "South Indian" },
        { title: "Healthy & Fresh Bowls", tag: "Fresh & Light", reason: "Low-oil crisp picks for a hot day.", keyword: "Healthy" },
        { title: "Cafe & Cool Drinks", tag: "Refreshing", reason: "Chill drinks and light bites.", keyword: "Cafe" },
      ],
    };
  }

  const bySlot: Record<typeof slot, { headline: string; picks: PickCard[] }> = {
    morning: {
      headline: "Fresh morning starters",
      picks: [
        { title: "Dosa & Idli Kitchens", tag: "Breakfast", reason: "Classic South Indian energizer.", keyword: "South Indian" },
        { title: "Bakery & Cafe", tag: "Morning Brew", reason: "Fresh coffee with light bites.", keyword: "Cafe" },
        { title: "Street Breakfast", tag: "Quick Start", reason: "Fast comforting breakfast.", keyword: "North Indian" },
      ],
    },
    lunch: {
      headline: "Balanced midday plates",
      picks: [
        { title: "North Indian Thali", tag: "Lunch Special", reason: "Complete meal in one order.", keyword: "North Indian" },
        { title: "Aromatic Biryani", tag: "Crowd Favorite", reason: "Rich flavor with quick delivery.", keyword: "Biryani" },
        { title: "South Indian Meals", tag: "Classic", reason: "Hearty midday plates.", keyword: "South Indian" },
      ],
    },
    evening: {
      headline: "Evening snack-time bites",
      picks: [
        { title: "Street Food & Chaat", tag: "Teatime", reason: "Crisp, tangy 5 PM cravings.", keyword: "Street" },
        { title: "Chinese & Momos", tag: "Light Bites", reason: "Shareable evening starters.", keyword: "Chinese" },
        { title: "Cafe & Beverages", tag: "Refreshing", reason: "Easy snack before dinner.", keyword: "Cafe" },
      ],
    },
    dinner: {
      headline: "Top picks for dinner tonight",
      picks: [
        { title: "Regional Biryani", tag: "Dinner Classic", reason: "Top-rated comfort dinner nearby.", keyword: "Biryani" },
        { title: "Curries & Tandoor", tag: "Feast Mode", reason: "Great for winding down or sharing.", keyword: "North Indian" },
        { title: "South Indian Dinner", tag: "Light & Warm", reason: "Crispy dosa and warm sambar.", keyword: "South Indian" },
      ],
    },
    late: {
      headline: "Late-night comfort food",
      picks: [
        { title: "Late-Night Biryani", tag: "Open Late", reason: "Filling comfort bowls open now.", keyword: "Biryani" },
        { title: "North Indian Curries", tag: "Warm Meal", reason: "Hearty midnight comfort.", keyword: "North Indian" },
        { title: "Chinese & Noodles", tag: "Fast Craving", reason: "Quick soothing late-night bowl.", keyword: "Chinese" },
      ],
    },
  };

  return {
    headline: bySlot[slot].headline,
    summary: `It's ${context?.weather ?? "Clear"} (${temp}°C) in ${city} right now — browse open kitchens and add directly to your cart.`,
    picks: bySlot[slot].picks,
  };
}

export function WeatherSuggestionsTab({
  user,
  cart,
  context,
  onRefreshContext,
  onOpenGenie,
  onCartUpdated,
  onError,
  onSuccess,
}: WeatherSuggestionsTabProps) {
  const [refreshTick, setRefreshTick] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<string>(() =>
    new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
  );

  const handleRefresh = () => {
    setRefreshing(true);
    setSelectedRest(null);
    onRefreshContext();
    setRefreshTick((t) => t + 1);
    setLastRefreshedAt(
      new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
    );
    window.setTimeout(() => setRefreshing(false), 450);
  };
  const [activeKeyword, setActiveKeyword] = useState<string>("");
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [selectedRest, setSelectedRest] = useState<Restaurant | null>(null);
  const [dishes, setDishes] = useState<MenuDish[]>([]);
  const [recommendedDishes, setRecommendedDishes] = useState<Array<MenuDish & { restaurant_name: string; eta_mins: number }>>([]);
  const [recLoading, setRecLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [menuLoading, setMenuLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const qtyByDish = useMemo(
    () => new Map(cart.items.map((item) => [item.dish_id, item.quantity])),
    [cart.items],
  );
  const timeInfo = useMemo(() => getTimeWindowInfo(), []);
  const weatherModel = useMemo(
    () => buildWeatherPicks(context, user, timeInfo.slot),
    [context, user, timeInfo.slot],
  );

  useEffect(() => {
    let alive = true;
    setLoading(true);
    const rotateResults = (list: Restaurant[]) => {
      if (list.length <= 6 || refreshTick === 0) return list.slice(0, 12);
      const offset = (refreshTick * 3) % list.length;
      const rotated = [...list.slice(offset), ...list.slice(0, offset)];
      return rotated.slice(0, 12);
    };

    const params: Record<string, string> = {
      city: user.city,
      openOnly: "true",
      limit: "30",
    };
    if (activeKeyword) params.q = activeKeyword;

    api
      .restaurants(params)
      .then((res) => {
        if (!alive) return;
        if (res.restaurants.length > 0 || !activeKeyword) {
          setRestaurants(rotateResults(res.restaurants));
          return;
        }
        return api
          .restaurants({ city: user.city, openOnly: "true", limit: "30" })
          .then((fallback) => {
            if (alive) setRestaurants(rotateResults(fallback.restaurants));
          });
      })
      .catch(() => {
        if (alive) setRestaurants([]);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [user.city, activeKeyword, refreshTick]);

  useEffect(() => {
    let alive = true;
    if (restaurants.length === 0 || selectedRest) {
      return;
    }
    setRecLoading(true);
    const sampleRests = restaurants.slice(0, 4);
    Promise.all(
      sampleRests.map((r) =>
        api
          .menu(r.id)
          .then((res) =>
            res.dishes
              .filter((d) => d.safeForUser)
              .map((d) => ({ ...d, restaurant_name: r.name, eta_mins: r.eta_mins })),
          )
          .catch(() => []),
      ),
    )
      .then((groups) => {
        if (!alive) return;
        const flat = groups.flat();
        const budgetCap = user.budget ?? null;
        const prioritized = budgetCap
          ? [...flat.filter((d) => d.price <= budgetCap), ...flat.filter((d) => d.price > budgetCap)]
          : flat;
        const unique: Array<MenuDish & { restaurant_name: string; eta_mins: number }> = [];
        const seen = new Set<string>();
        for (const d of prioritized) {
          const k = `${d.restaurant_name}:${d.name.toLowerCase()}`;
          if (seen.has(k)) continue;
          seen.add(k);
          unique.push(d);
        }
        const offset = unique.length > 6 && refreshTick > 0 ? (refreshTick * 4) % unique.length : 0;
        const rotated = [...unique.slice(offset), ...unique.slice(0, offset)];
        setRecommendedDishes(rotated.slice(0, 6));
      })
      .finally(() => {
        if (alive) setRecLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [restaurants, refreshTick, selectedRest, user.budget]);

  const openMenu = async (r: Restaurant) => {
    setSelectedRest(r);
    setMenuLoading(true);
    try {
      const res = await api.menu(r.id);
      setDishes(res.dishes);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to load menu");
    } finally {
      setMenuLoading(false);
    }
  };

  const handleAdd = async (dish: MenuDish) => {
    setBusyId(dish.id);
    try {
      await api.addToCart(dish.id, 1);
      onCartUpdated();
      onSuccess(`Added ${dish.name} to cart`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Blocked by safety guardrail");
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

  return (
    <div className="space-y-5">
      {/* Live Weather & Time Hero Card */}
      <section className="rounded-xl border border-[#E8E6E1] bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#D94E1F]">
              Live Weather &amp; Time Picks · {context?.city ?? user.city}
            </p>
            <h2 className="font-editorial mt-1 text-2xl font-bold text-[#141413]">
              {weatherModel.headline}
            </h2>
            <p className="mt-1 text-xs text-[#5C5A55]">{weatherModel.summary}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-3 rounded-lg border border-[#E8E6E1] bg-[#FAFAF8] px-4 py-2.5">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-[#5C5A55]">
                  {timeInfo.label}
                </p>
                <p className="font-num text-sm font-bold text-[#141413]">{timeInfo.timeStr}</p>
              </div>
              <div className="h-8 w-px bg-[#E8E6E1]" />
              <div className="text-right">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-[#5C5A55]">
                  {context?.weather ?? "Clear"}
                </p>
                <p className="font-num text-lg font-bold text-[#D94E1F]">
                  {context?.temp_c !== null && context?.temp_c !== undefined
                    ? `${context.temp_c}°C`
                    : "—"}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={refreshing}
              onClick={handleRefresh}
              className="rounded-lg border border-[#E8E6E1] bg-white px-3.5 py-2.5 text-xs font-semibold text-[#141413] hover:border-[#D94E1F] hover:text-[#D94E1F] disabled:opacity-50"
            >
              {refreshing ? "Refreshing..." : "Refresh Picks"}
            </button>
          </div>
        </div>

        {/* Dynamic selection criteria explainer + quick Genie CTA */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E8E6E1] bg-[#FAFAF8] px-3.5 py-2.5 text-[11px]">
          <div className="space-y-1 text-[#5C5A55]">
            <p className="font-semibold text-[#141413]">
              How these picks are selected right now{" "}
              <span className="font-normal text-[#5C5A55]">(updated {lastRefreshedAt})</span>:
            </p>
            <p className="leading-relaxed">
              Genie filters open kitchens in <strong>{context?.city ?? user.city}</strong>, ranks matches for{" "}
              <strong>{context?.weather ?? "Clear"} ({context?.temp_c ?? 26}°C)</strong> during{" "}
              <strong>{timeInfo.label}</strong>, enforces your <strong>{user.diet}</strong> firewall
              {user.allergens.length > 0 ? ` and blocks ${user.allergens.map((a) => a.replace(/_/g, " ")).join(", ")}` : ""},
              {user.budget ? ` prioritises dishes within ₹${user.budget},` : ""} and rotates new spots every time you click Refresh.
            </p>
            <div className="flex flex-wrap gap-1.5">
              <span className="rounded bg-white px-2 py-0.5 border border-[#E8E6E1]">
                City: <strong>{context?.city ?? user.city}</strong>
              </span>
              <span className="rounded bg-white px-2 py-0.5 border border-[#E8E6E1]">
                Time slot: <strong>{timeInfo.label}</strong>
              </span>
              <span className="rounded bg-white px-2 py-0.5 border border-[#E8E6E1]">
                Weather: <strong>{context?.weather ?? "Clear"} ({context?.temp_c ?? 26}°C)</strong>
              </span>
              <span className="rounded bg-[#EDF6F2] px-2 py-0.5 border border-[#1E6F50]/25 text-[#1E6F50]">
                Diet: <strong>{user.diet}</strong>
              </span>
              {user.allergens.length > 0 && (
                <span className="rounded bg-[#FCEEEE] px-2 py-0.5 border border-[#B91C1C]/25 text-[#B91C1C]">
                  Excluding: <strong>{user.allergens.map((a) => a.replace(/_/g, " ")).join(", ")}</strong>
                </span>
              )}
              {user.budget && (
                <span className="rounded bg-white px-2 py-0.5 border border-[#E8E6E1]">
                  Budget: <strong>≤ ₹{user.budget}</strong>
                </span>
              )}
              <span className="rounded bg-white px-2 py-0.5 border border-[#E8E6E1]">
                <strong>Open restaurants only</strong>
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenGenie}
            className="shrink-0 rounded-full bg-[#E85D04] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#CF5203]"
          >
            Want something else? Ask Genie →
          </button>
        </div>
      </section>

      {/* Craving Filter Cards — stay inside Weather & Picks tab */}
      <section className="grid gap-3 sm:grid-cols-3">
        {weatherModel.picks.map((pick) => {
          const active = activeKeyword === pick.keyword;
          return (
            <button
              key={pick.title}
              type="button"
              onClick={() => {
                setSelectedRest(null);
                setActiveKeyword(active ? "" : pick.keyword);
              }}
              className={`flex flex-col justify-between rounded-xl border p-4 text-left transition-colors ${
                active
                  ? "border-[#E85D04] bg-[#FFF8F4] ring-1 ring-[#E85D04]/30"
                  : "border-[#E8E6E1] bg-white hover:border-[#E85D04]/50"
              }`}
            >
              <div>
                <span className="inline-block rounded-full bg-[#FFF5F1] px-2.5 py-0.5 text-[10px] font-semibold text-[#D94E1F]">
                  {pick.tag}
                </span>
                <h3 className="mt-2 text-sm font-semibold text-[#141413]">{pick.title}</h3>
                <p className="mt-1 text-xs text-[#5C5A55]">{pick.reason}</p>
              </div>
              <span className="mt-4 inline-flex items-center justify-center rounded-md bg-[#141413] px-3 py-1.5 text-xs font-semibold text-white">
                {active ? "Showing Matches ✓" : "Browse Open Spots"}
              </span>
            </button>
          );
        })}
      </section>

      {/* Specific Dishes Curated for Current Time & Weather */}
      {!selectedRest && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#141413]">
                Recommended Dishes for {timeInfo.label} · {context?.weather ?? "Clear"} ({context?.temp_c ?? 26}°C)
              </h3>
              <p className="text-[11px] text-[#5C5A55]">
                Safe {user.diet} picks from open kitchens in {user.city}
                {user.budget ? ` · prioritised ≤ ₹${user.budget}` : ""} — click Refresh Picks above for new dishes.
              </p>
            </div>
          </div>

          {recLoading && recommendedDishes.length === 0 ? (
            <div className="rounded-lg border border-[#E8E6E1] bg-white p-6 text-center text-xs text-[#5C5A55]">
              Finding dishes for right now...
            </div>
          ) : recommendedDishes.length > 0 ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {recommendedDishes.map((dish) => {
                const qty = qtyByDish.get(dish.id) ?? 0;
                const isBusy = busyId === dish.id;
                return (
                  <div
                    key={dish.id}
                    className="flex flex-col justify-between rounded-lg border border-[#E8E6E1] bg-white p-3.5"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="text-sm font-semibold text-[#141413]">{dish.name}</h4>
                        <span className="font-num shrink-0 text-sm font-semibold text-[#141413]">
                          ₹{dish.price}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-[#5C5A55]">
                        {dish.restaurant_name} · {dish.eta_mins}m ETA · {dish.diet}
                        {dish.is_jain ? " · Jain" : ""}
                      </p>
                    </div>
                    <div className="mt-3 flex items-center justify-between border-t border-[#E8E6E1] pt-2.5">
                      <span className="text-[11px] font-medium text-[#1E6F50]">Verified safe</span>
                      {qty > 0 ? (
                        <div className="inline-flex h-7 items-center overflow-hidden rounded-md border border-[#1E6F50] bg-white">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleChangeQty(dish, qty - 1)}
                            className="flex h-full w-7 items-center justify-center text-xs font-semibold text-[#1E6F50] hover:bg-[#EDF6F2]"
                          >
                            −
                          </button>
                          <span className="font-num min-w-[22px] text-center text-xs font-semibold text-[#1E6F50]">
                            {qty}
                          </span>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleChangeQty(dish, qty + 1)}
                            className="flex h-full w-7 items-center justify-center text-xs font-semibold text-[#1E6F50] hover:bg-[#EDF6F2]"
                          >
                            +
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleAdd(dish)}
                          className="h-7 rounded-md bg-[#141413] px-3 text-xs font-semibold text-white hover:bg-[#D94E1F] disabled:opacity-50"
                        >
                          {isBusy ? "..." : "Add"}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
        </section>
      )}

      {/* Inline Restaurant Browser & Manual Menu Ordering */}
      {selectedRest ? (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#141413] p-5 text-white">
            <div>
              <button
                type="button"
                onClick={() => setSelectedRest(null)}
                className="mb-2 inline-flex items-center gap-1 rounded bg-white/10 px-2 py-0.5 text-[11px] font-medium text-white/90 hover:bg-white/20"
              >
                ← Back to Weather Picks
              </button>
              <h3 className="font-editorial text-xl font-bold">{selectedRest.name}</h3>
              <p className="mt-0.5 text-xs text-white/75">
                {selectedRest.cuisine} · {selectedRest.eta_mins}m ETA · ★{" "}
                {selectedRest.rating.toFixed(1)}
              </p>
            </div>
          </div>

          {menuLoading ? (
            <p className="py-8 text-center text-xs text-[#5C5A55]">Loading menu...</p>
          ) : (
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
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="text-sm font-semibold text-[#141413]">{dish.name}</h4>
                        <span className="font-num text-sm font-semibold text-[#141413]">
                          ₹{dish.price}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-[#5C5A55]">
                        {dish.diet}
                        {dish.is_jain ? " · Jain" : ""} · spice {dish.spice_level}/5 ·{" "}
                        {dish.prep_time_mins}m prep
                      </p>
                      {dish.allergens.length > 0 && (
                        <p className="mt-1 text-[11px] text-[#5C5A55]">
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
                            className="flex h-full w-8 items-center justify-center text-sm font-semibold text-[#1E6F50] hover:bg-[#EDF6F2]"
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
                            className="flex h-full w-8 items-center justify-center text-sm font-semibold text-[#1E6F50] hover:bg-[#EDF6F2]"
                          >
                            +
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={!dish.safeForUser || isBusy}
                          onClick={() => void handleAdd(dish)}
                          className="h-8 rounded-md bg-[#141413] px-4 text-xs font-semibold text-white hover:bg-[#D94E1F] disabled:cursor-not-allowed disabled:bg-[#F3F2EE] disabled:text-[#5C5A55]"
                        >
                          {isBusy ? "..." : "Add"}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : (
        <section className="rounded-xl border border-[#E8E6E1] bg-white p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#5C5A55]">
              {activeKeyword
                ? `Open Now · ${activeKeyword} in ${user.city}`
                : `Open Now in ${user.city}`}
            </h3>
            {activeKeyword && (
              <button
                type="button"
                onClick={() => setActiveKeyword("")}
                className="text-xs font-semibold text-[#E85D04] hover:underline"
              >
                Clear filter
              </button>
            )}
          </div>

          {loading ? (
            <p className="py-6 text-center text-xs text-[#5C5A55]">Loading open restaurants...</p>
          ) : restaurants.length === 0 ? (
            <p className="py-6 text-center text-xs text-[#5C5A55]">
              No open restaurants found right now in {user.city}.
            </p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {restaurants.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => void openMenu(r)}
                  className="flex flex-col justify-between rounded-lg border border-[#E8E6E1] bg-[#FAFAF8] p-4 text-left transition-colors hover:border-[#141413] hover:bg-white"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-num text-[10px] text-[#5C5A55]">{r.id}</span>
                      <span className="rounded bg-[#EDF6F2] px-1.5 py-0.5 text-[10px] font-medium text-[#1E6F50]">
                        Open
                      </span>
                    </div>
                    <h4 className="mt-1.5 text-sm font-semibold text-[#141413]">{r.name}</h4>
                    <p className="mt-0.5 text-xs text-[#5C5A55]">{r.cuisine}</p>
                  </div>
                  <div className="mt-3 flex items-center justify-between border-t border-[#E8E6E1] pt-2 text-xs">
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
        </section>
      )}
    </div>
  );
}
