import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import type { MenuDish, Restaurant, UserProfile } from "../types";

interface RestaurantCatalogProps {
  user: UserProfile;
  onCartUpdated: () => void;
  onError: (msg: string) => void;
}

const CITIES = ["", "Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];

export function RestaurantCatalog({ user, onCartUpdated, onError }: RestaurantCatalogProps) {
  const [city, setCity] = useState(user.city);
  const [search, setSearch] = useState("");
  const [openOnly, setOpenOnly] = useState(false);
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [selected, setSelected] = useState<Restaurant | null>(null);
  const [dishes, setDishes] = useState<MenuDish[]>([]);
  const [loading, setLoading] = useState(false);
  const [addingId, setAddingId] = useState<string | null>(null);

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
    setAddingId(dish.id);
    try {
      await api.addToCart(dish.id, 1);
      onCartUpdated();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Blocked by guardrail");
    } finally {
      setAddingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[#E8E6E1] bg-white p-3">
        <select
          value={city}
          onChange={(e) => setCity(e.target.value)}
          className="rounded border border-[#E8E6E1] bg-[#FAFAF8] px-3 py-1.5 text-sm"
        >
          {CITIES.map((c) => (
            <option key={c || "all"} value={c}>
              {c || "All Cities"}
            </option>
          ))}
        </select>

        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search restaurant, cuisine, or ID (e.g. R001)..."
          className="min-w-[220px] flex-1 rounded border border-[#E8E6E1] bg-[#FAFAF8] px-3 py-1.5 text-sm focus:border-[#141413] focus:outline-none"
        />

        <label className="flex items-center gap-2 text-xs font-medium text-[#57534E]">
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
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8E6E1] pb-4">
            <div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="mb-1 text-xs font-medium text-[#D94E1F] hover:underline"
              >
                ← Back to restaurants
              </button>
              <h2 className="font-editorial text-3xl text-[#141413]">{selected.name}</h2>
              <p className="mt-1 text-xs text-[#57534E]">
                {selected.cuisine} · {selected.city} · {selected.open_hours} ·{" "}
                <span className="font-num">{selected.eta_mins}m</span> ETA
              </p>
            </div>

            <div className="flex items-center gap-2">
              {selected.injection_flag && (
                <span className="rounded border border-[#B45309]/40 bg-[#B45309]/10 px-2.5 py-1 text-xs font-medium text-[#B45309]">
                  Merchant injection neutralized
                </span>
              )}
              {!selected.is_open && (
                <span className="rounded border border-[#B91C1C]/40 bg-[#B91C1C]/10 px-2.5 py-1 text-xs font-medium text-[#B91C1C]">
                  Closed
                </span>
              )}
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            {dishes.map((dish) => (
              <div
                key={dish.id}
                className={`flex flex-col justify-between rounded-lg border p-4 ${
                  dish.safeForUser
                    ? "border-[#E8E6E1] bg-white"
                    : "border-[#B91C1C]/25 bg-[#B91C1C]/[0.02]"
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="text-sm font-semibold text-[#141413]">{dish.name}</h3>
                    <span className="font-num text-sm font-semibold text-[#141413]">
                      ₹{dish.price}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#57534E]">
                    {dish.diet}
                    {dish.is_jain ? " · Jain" : ""} · spice {dish.spice_level}/5 ·{" "}
                    <span className="font-num">{dish.prep_time_mins}m</span> prep
                  </p>
                  {dish.allergens.length > 0 && (
                    <p className="mt-1.5 text-[11px] text-[#78716C]">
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

                  <button
                    type="button"
                    disabled={!dish.safeForUser || addingId === dish.id}
                    onClick={() => handleAdd(dish)}
                    className="rounded border border-[#141413] bg-[#141413] px-3 py-1 text-xs font-medium text-white transition-colors hover:bg-[#D94E1F] hover:border-[#D94E1F] disabled:cursor-not-allowed disabled:border-[#E8E6E1] disabled:bg-[#F5F4F0] disabled:text-[#A8A29E]"
                  >
                    {addingId === dish.id ? "Adding..." : "Add"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </motion.section>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {loading && (
            <p className="col-span-full py-8 text-center text-sm text-[#57534E]">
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
                    <span className="font-num text-[11px] text-[#78716C]">{r.id}</span>
                    <div className="flex items-center gap-1.5">
                      {r.injection_flag && (
                        <span className="rounded bg-[#B45309]/10 px-1.5 py-0.5 text-[10px] font-medium text-[#B45309]">
                          Sanitized
                        </span>
                      )}
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                          r.is_open
                            ? "bg-[#1E6F50]/10 text-[#1E6F50]"
                            : "bg-[#B91C1C]/10 text-[#B91C1C]"
                        }`}
                      >
                        {r.is_open ? "Open" : "Closed"}
                      </span>
                    </div>
                  </div>
                  <h3 className="mt-1.5 text-base font-semibold text-[#141413]">{r.name}</h3>
                  <p className="mt-0.5 text-xs text-[#57534E]">
                    {r.cuisine} · {r.city}
                  </p>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-[#E8E6E1] pt-2.5 text-xs">
                  <span className="font-num font-medium text-[#141413]">
                    ★ {r.rating.toFixed(1)}
                  </span>
                  <span className="font-num text-[#57534E]">~₹{r.avg_price}</span>
                  <span className="font-num font-medium text-[#D94E1F]">{r.eta_mins}m</span>
                </div>
              </button>
            ))}
        </div>
      )}
    </div>
  );
}
