import { useEffect, useState, type FormEvent } from "react";
import { api } from "../lib/api";
import type { GroupMode, GroupOrder, OrderRecord, Restaurant, UserDiet, UserProfile } from "../types";
import { ConfirmDialog } from "./ConfirmDialog";

interface GroupOrderViewProps {
  user: UserProfile;
  initialShareCode?: string;
  onCartUpdated: () => void;
  onOrdersPlaced?: (orders: OrderRecord[]) => void;
  onError: (msg: string) => void;
  onSuccess: (msg: string) => void;
}

const ALLERGENS = ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"];

function extractShareCode(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/\/group\/([A-Za-z0-9_-]+)/i);
  return (match?.[1] ?? trimmed).replace(/^#+/, "").toUpperCase();
}

export function GroupOrderView({
  user,
  initialShareCode,
  onCartUpdated,
  onOrdersPlaced,
  onError,
  onSuccess,
}: GroupOrderViewProps) {
  const [group, setGroup] = useState<GroupOrder | null>(null);
  const [shareInput, setShareInput] = useState(initialShareCode ?? "");
  const [openRestaurants, setOpenRestaurants] = useState<Restaurant[]>([]);
  const [restaurantId, setRestaurantId] = useState("");
  const [browseRestaurantId, setBrowseRestaurantId] = useState("");
  const [createMode, setCreateMode] = useState<GroupMode>("LOCKED");
  const [displayName, setDisplayName] = useState("");
  const [diet, setDiet] = useState<UserDiet>("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [activeMemberId, setActiveMemberId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dishBusyId, setDishBusyId] = useState<string | null>(null);
  const [checkoutConfirmOpen, setCheckoutConfirmOpen] = useState(false);
  const [suggestedRest, setSuggestedRest] = useState("");
  const [suggestedList, setSuggestedList] = useState<string[]>([]);
  const [pendingRestSwitch, setPendingRestSwitch] = useState<string | null>(null);

  const targetCity = group?.city ?? user.city;
  useEffect(() => {
    api
      .restaurants({ city: targetCity, openOnly: "true", limit: "120" })
      .then((res) => {
        setOpenRestaurants(res.restaurants);
        if (res.restaurants.length > 0) {
          setRestaurantId((curr) =>
            curr && res.restaurants.some((r) => r.id === curr) ? curr : res.restaurants[0]!.id,
          );
          setBrowseRestaurantId((curr) =>
            curr && res.restaurants.some((r) => r.id === curr) ? curr : res.restaurants[0]!.id,
          );
        }
      })
      .catch(() => setOpenRestaurants([]));
  }, [targetCity]);

  const selectDefaultMember = (g: GroupOrder) => {
    setActiveMemberId((curr) => {
      if (curr && g.members.some((m) => m.id === curr)) return curr;
      return g.members[g.members.length - 1]?.id ?? null;
    });
  };

  useEffect(() => {
    if (!initialShareCode) return;
    setBusy(true);
    api
      .getGroup(initialShareCode.trim())
      .then((res) => {
        setGroup(res.group);
        setShareInput(res.group.share_code);
        if (res.group.restaurant_id) setBrowseRestaurantId(res.group.restaurant_id);
        selectDefaultMember(res.group);
      })
      .catch((err) => onError(err instanceof Error ? err.message : "Group not found"))
      .finally(() => setBusy(false));
  }, [initialShareCode, onError]);

  const handleCreate = async () => {
    setBusy(true);
    try {
      const restId = restaurantId.trim() || undefined;
      const res = await api.createGroup(user.city, restId, createMode);
      setGroup(res.group);
      setShareInput(res.group.share_code);
      if (res.group.restaurant_id) setBrowseRestaurantId(res.group.restaurant_id);
      selectDefaultMember(res.group);
      window.history.replaceState({}, "", `/group/${res.group.share_code}`);
      onSuccess(
        `Group ${res.group.share_code} (${createMode === "OPEN" ? "Multi-Restaurant" : "Single-Restaurant"}) created!`,
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not create group order");
    } finally {
      setBusy(false);
    }
  };

  const handleLoad = async (e: FormEvent) => {
    e.preventDefault();
    const code = extractShareCode(shareInput);
    if (!code) {
      onError("Enter a valid share code or paste the /group/... link");
      return;
    }
    setBusy(true);
    try {
      const res = await api.getGroup(code);
      setGroup(res.group);
      setShareInput(res.group.share_code);
      if (res.group.restaurant_id) setBrowseRestaurantId(res.group.restaurant_id);
      selectDefaultMember(res.group);
      window.history.replaceState({}, "", `/group/${res.group.share_code}`);
      onSuccess(`Loaded group ${res.group.share_code}`);
    } catch (err) {
      onError(err instanceof Error ? err.message : `Group ${code} not found`);
    } finally {
      setBusy(false);
    }
  };

  const handleSwitchBrowseRestaurant = async (nextId: string, persistForHost = false, keepExisting = true) => {
    const clean = nextId.trim().toUpperCase();
    setBrowseRestaurantId(clean);
    if (!group || !clean) return;
    try {
      if (persistForHost && group.is_host) {
        const res = await api.switchGroupRestaurant(group.share_code, {
          restaurantId: clean,
          keepExisting,
        });
        setGroup(res.group);
        onSuccess(
          keepExisting && group.items.length > 0 && res.group.mode === "OPEN"
            ? "Switched restaurant — kept existing items (now Multi-Restaurant so everyone can order from both)."
            : `Restaurant updated to ${res.group.restaurant_name ?? clean}.`,
        );
      } else {
        const res = await api.getGroup(group.share_code, clean);
        setGroup(res.group);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : `Could not switch to restaurant ${clean}`);
    }
  };

  useEffect(() => {
    if (!group || group.status !== "OPEN") return;
    const timer = setInterval(() => {
      api
        .getGroup(group.share_code, group.mode === "OPEN" ? browseRestaurantId : undefined)
        .then((res) => setGroup(res.group))
        .catch(() => {});
    }, 3000);
    return () => clearInterval(timer);
  }, [group?.share_code, group?.status, group?.mode, browseRestaurantId]);

  const handleJoin = async (e: FormEvent) => {
    e.preventDefault();
    if (!group || !displayName.trim()) return;
    setBusy(true);
    try {
      const res = await api.joinGroup(group.share_code, { displayName, diet, allergens });
      setGroup(res.group);
      const joined = res.group.members.find(
        (m) => m.display_name.toLowerCase() === displayName.trim().toLowerCase(),
      );
      if (joined) setActiveMemberId(joined.id);
      setDisplayName("");
      setAllergens([]);
      onSuccess(`${joined?.display_name ?? "Member"} joined the group`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not join group");
    } finally {
      setBusy(false);
    }
  };

  const handleSetItemQty = async (dishId: string, nextQty: number) => {
    if (!group || !activeMemberId) {
      onError("Join or select a member name before adding dishes.");
      return;
    }
    setDishBusyId(dishId);
    try {
      const res = await api.setGroupItem(group.share_code, {
        memberId: activeMemberId,
        dishId,
        quantity: nextQty,
      });
      setGroup(res.group);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not update group item");
    } finally {
      setDishBusyId(null);
    }
  };

  const handleHostCheckout = async () => {
    if (!group) return;
    setBusy(true);
    try {
      const res = await api.checkoutGroup(group.share_code);
      setGroup(res.group);
      setCheckoutConfirmOpen(false);
      onSuccess("Group bag moved to your cart — select each restaurant pill to preview & place!");
      onCartUpdated();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not load group order to cart");
    } finally {
      setBusy(false);
    }
  };

  const handlePlaceAll = async () => {
    if (!group) return;
    setBusy(true);
    try {
      const res = await api.placeAllGroup(group.share_code);
      setGroup(res.group);
      setPlaceAllConfirmOpen(false);
      onSuccess(
        `Placed ${res.orders.length} live order${res.orders.length === 1 ? "" : "s"} across restaurants!`,
      );
      onOrdersPlaced?.(res.orders);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not place all group orders");
    } finally {
      setBusy(false);
    }
  };

  const activeMember = group?.members.find((m) => m.id === activeMemberId) ?? null;

  const qtyForActiveMember = (dishId: string) => {
    if (!group || !activeMemberId) return 0;
    return (
      group.items.find((i) => i.member_id === activeMemberId && i.dish_id === dishId)?.quantity ?? 0
    );
  };

  const restaurantBags = group?.restaurants ?? [];

  return (
    <>
      <div className="space-y-6">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-lg border border-[#E8E6E1] bg-white p-5">
            <h2 className="text-sm font-semibold text-[#141413]">Start a Group Order</h2>
            <p className="mt-1 text-xs text-[#57534E]">
              Choose Single-Restaurant (locked) or Multi-Restaurant (open) so everyone orders safely.
            </p>
            <div className="mt-3 flex gap-1.5">
              <button
                type="button"
                onClick={() => setCreateMode("LOCKED")}
                className={`flex-1 rounded border px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                  createMode === "LOCKED"
                    ? "border-[#141413] bg-[#141413] text-white"
                    : "border-[#E8E6E1] bg-[#FAFAF8] text-[#5C5A55]"
                }`}
              >
                Single Restaurant (Locked)
              </button>
              <button
                type="button"
                onClick={() => setCreateMode("OPEN")}
                className={`flex-1 rounded border px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                  createMode === "OPEN"
                    ? "border-[#D94E1F] bg-[#D94E1F] text-white"
                    : "border-[#E8E6E1] bg-[#FAFAF8] text-[#5C5A55]"
                }`}
              >
                Multi-Restaurant (Open)
              </button>
            </div>
            <div className="mt-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCreate()}
                className="w-full rounded bg-[#D94E1F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C2441A] disabled:opacity-50"
              >
                Create Group Link
              </button>
            </div>
          </div>

          <form onSubmit={handleLoad} className="rounded-lg border border-[#E8E6E1] bg-white p-5">
            <h2 className="text-sm font-semibold text-[#141413]">Open Existing Group</h2>
            <p className="mt-1 text-xs text-[#57534E]">
              Paste a share code to join, set your allergens, and add your dishes.
            </p>
            <div className="mt-4 flex gap-2">
              <input
                value={shareInput}
                onChange={(e) => setShareInput(e.target.value)}
                placeholder="Share code (e.g. A1B2C3D4)"
                className="font-num flex-1 rounded border border-[#E8E6E1] bg-[#FAFAF8] px-3 py-2 text-xs uppercase"
              />
              <button
                type="submit"
                disabled={busy}
                className="rounded bg-[#141413] px-4 py-2 text-xs font-semibold text-white hover:bg-[#D94E1F] disabled:opacity-50"
              >
                Load
              </button>
            </div>
          </form>
        </div>

        {group && (
          <div className="space-y-5 rounded-lg border border-[#E8E6E1] bg-white p-5">
            {/* Header bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8E6E1] pb-4">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wider text-[#5C5A55]">
                  {group.mode === "OPEN" ? "Multi-Restaurant (Open)" : "Single Restaurant (Locked)"} ·{" "}
                  {group.status}
                </p>
                <div className="mt-0.5 flex items-center gap-2">
                  <p className="font-num text-sm font-semibold text-[#141413]">
                    /group/{group.share_code}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      const url = `${window.location.origin}/group/${group.share_code}`;
                      void navigator.clipboard
                        ?.writeText(url)
                        .then(() => onSuccess("Group share link copied"))
                        .catch(() => onError("Could not copy link"));
                    }}
                    className="rounded border border-[#E8E6E1] bg-[#FAFAF8] px-2 py-0.5 text-[11px] font-medium text-[#141413] hover:border-[#141413]/40"
                  >
                    Copy link
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 text-xs">
                <span className="rounded border border-[#1E6F50]/30 bg-[#EDF6F2] px-2.5 py-1 font-medium text-[#1E6F50]">
                  Strictest diet: {group.strictest_diet.toUpperCase()}
                </span>
                <span className="rounded border border-[#B91C1C]/30 bg-[#FCEEEE] px-2.5 py-1 font-medium text-[#B91C1C]">
                  Union allergens:{" "}
                  {group.union_allergens.length > 0 ? group.union_allergens.join(", ") : "none"}
                </span>
              </div>
            </div>

            {/* Members */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#5C5A55]">
                  Who Joined ({group.members.length})
                </h3>
                {activeMember && (
                  <span className="text-xs text-[#5C5A55]">
                    Ordering as:{" "}
                    <strong className="text-[#141413]">{activeMember.display_name}</strong>
                  </span>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {group.members.map((m) => {
                  const selected = m.id === activeMemberId;
                  const memberItemCount = group.items
                    .filter((i) => i.member_id === m.id)
                    .reduce((sum, i) => sum + i.quantity, 0);
                  const statusLabel =
                    group.status !== "OPEN"
                      ? memberItemCount > 0
                        ? `Ordered (${memberItemCount})`
                        : "Done"
                      : memberItemCount > 0
                        ? `Added ${memberItemCount} item${memberItemCount === 1 ? "" : "s"}`
                        : selected
                          ? "Choosing..."
                          : "Joined";
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setActiveMemberId(m.id)}
                      className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                        selected
                          ? "border-[#D94E1F] bg-[#FFF5F1]"
                          : "border-[#E8E6E1] bg-[#FAFAF8] hover:border-[#141413]/40"
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-semibold text-[#141413]">
                          {m.display_name}
                        </span>
                        {m.is_host && (
                          <span className="rounded bg-[#141413] px-1.5 py-0.5 text-[9px] font-semibold uppercase text-white">
                            Host
                          </span>
                        )}
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9px] font-semibold ${
                            memberItemCount > 0
                              ? "bg-[#EDF6F2] text-[#1E6F50]"
                              : selected && group.status === "OPEN"
                                ? "bg-[#FEF6EA] text-[#B45309]"
                                : "bg-[#E8E6E1]/70 text-[#5C5A55]"
                          }`}
                        >
                          {selected && group.status === "OPEN" && memberItemCount === 0 && (
                            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#B45309]" />
                          )}
                          {statusLabel}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-[#5C5A55]">
                        {m.diet.toUpperCase()}
                        {m.allergens.length > 0 ? ` · no ${m.allergens.join(", ")}` : " · no allergens"}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Join form */}
            {group.status === "OPEN" && (
              <form
                onSubmit={handleJoin}
                className="grid gap-3 rounded-lg border border-[#E8E6E1] bg-[#FAFAF8] p-4 sm:grid-cols-3"
              >
                <p className="text-xs font-semibold text-[#141413] sm:col-span-3">
                  Join or Update Restrictions
                </p>
                <input
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Your name (e.g. Priya)"
                  className="rounded border border-[#E8E6E1] bg-white px-3 py-1.5 text-xs"
                />
                <select
                  value={diet}
                  onChange={(e) => setDiet(e.target.value as UserDiet)}
                  className="rounded border border-[#E8E6E1] bg-white px-3 py-1.5 text-xs"
                >
                  <option value="jain">Jain</option>
                  <option value="veg">Veg</option>
                  <option value="eggetarian">Eggetarian</option>
                  <option value="nonveg">Non-Veg</option>
                </select>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded bg-[#141413] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#D94E1F] disabled:opacity-50"
                >
                  Join / Save Restrictions
                </button>
                <div className="flex flex-wrap gap-1.5 sm:col-span-3">
                  {ALLERGENS.map((a) => {
                    const active = allergens.includes(a);
                    return (
                      <button
                        key={a}
                        type="button"
                        onClick={() =>
                          setAllergens((prev) =>
                            prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a],
                          )
                        }
                        className={`rounded border px-2 py-0.5 text-[11px] transition-colors ${
                          active
                            ? "border-[#B91C1C] bg-[#FCEEEE] font-medium text-[#B91C1C]"
                            : "border-[#E8E6E1] bg-white text-[#57534E] hover:border-[#141413]/40"
                        }`}
                      >
                        No {a.replace("_", " ")}
                      </button>
                    );
                  })}
                </div>
              </form>
            )}

            {/* Suggest a Restaurant */}
            {group.status === "OPEN" && (
              <div className="space-y-2 rounded-lg border border-[#E8E6E1] bg-[#FAFAF8] p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={suggestedRest}
                    onChange={(e) => setSuggestedRest(e.target.value)}
                    placeholder="Suggest a restaurant for the group..."
                    className="min-w-[200px] flex-1 rounded border border-[#E8E6E1] bg-white px-3 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const val = suggestedRest.trim();
                      if (!val) return;
                      setSuggestedList((prev) => (prev.includes(val) ? prev : [...prev, val]));
                      setSuggestedRest("");
                    }}
                    className="rounded bg-[#141413] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#D94E1F]"
                  >
                    Suggest
                  </button>
                </div>
                {suggestedList.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {suggestedList.map((s) => (
                      <span
                        key={s}
                        className="rounded-full border border-[#E8E6E1] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#141413]"
                      >
                        {s}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Tagged Group Bag grouped by restaurant */}
            <div className="rounded-lg border border-[#E8E6E1] bg-[#FAFAF8] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8E6E1] pb-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#5C5A55]">
                  Tagged Group Bag ({restaurantBags.length} restaurant{restaurantBags.length === 1 ? "" : "s"})
                </h3>
                <span className="font-num text-sm font-bold text-[#141413]">
                  Group Total: ₹{group.total_amount}
                </span>
              </div>

              {restaurantBags.length === 0 ? (
                <p className="py-4 text-center text-xs text-[#5C5A55]">
                  No items added yet. Select your name above and tap Add on safe dishes below.
                </p>
              ) : (
                <div className="mt-3 space-y-3">
                  {restaurantBags.map((bag) => (
                    <div
                      key={bag.restaurant_id}
                      className="rounded-md border border-[#E8E6E1] bg-white p-3"
                    >
                      <div className="flex items-center justify-between border-b border-[#E8E6E1] pb-1.5">
                        <span className="text-xs font-semibold text-[#141413]">
                          {bag.restaurant_name} ({bag.item_count} item{bag.item_count === 1 ? "" : "s"})
                        </span>
                        <span className="font-num text-xs font-semibold text-[#141413]">
                          ₹{bag.subtotal}
                        </span>
                      </div>
                      <ul className="mt-2 space-y-1">
                        {bag.items.map((item) => (
                          <li
                            key={item.id}
                            className="flex items-center justify-between text-xs text-[#5C5A55]"
                          >
                            <span>
                              <strong className="text-[#141413]">{item.member_name}:</strong>{" "}
                              {item.quantity} × {item.dish_name}
                            </span>
                            <span className="font-num">₹{item.line_total}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}

              {group.is_host && group.status === "OPEN" && group.items.length > 0 && (
                <div className="mt-4">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setCheckoutConfirmOpen(true)}
                    className="w-full rounded-md bg-[#D94E1F] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#C2441A] disabled:opacity-50"
                  >
                    Move Group Bag to Host Cart (₹{group.total_amount})
                  </button>
                </div>
              )}
              {!group.is_host && group.status === "OPEN" && (
                <p className="mt-3 text-[11px] text-[#5C5A55]">
                  Waiting for the group host to review everyone&apos;s items and place the final order.
                </p>
              )}
            </div>

            {/* Restaurant dropdown switcher (OPEN mode: everyone can switch; LOCKED mode: host chooses before first item) */}
            {group.status === "OPEN" && (
              group.mode === "OPEN" ? (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#D94E1F]/25 bg-[#FFF5F1]/60 p-3">
                  <span className="text-xs font-semibold text-[#141413]">
                    Choose restaurant menu:
                  </span>
                  <select
                    value={browseRestaurantId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      void handleSwitchBrowseRestaurant(nextId);
                    }}
                    className="min-w-[200px] flex-1 rounded border border-[#E8E6E1] bg-white px-2.5 py-1.5 text-xs text-[#141413]"
                  >
                    {openRestaurants.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({r.cuisine} · {r.eta_mins}m)
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E8E6E1] bg-[#FAFAF8] p-3">
                  <span className="text-xs text-[#5C5A55]">
                    Single-restaurant order:{" "}
                    <strong className="text-[#141413]">
                      {group.restaurant_name ?? group.restaurant_id}
                    </strong>
                    
                  </span>
                  {openRestaurants.length > 0 && (
                    <select
                      value={browseRestaurantId}
                      disabled={!group.is_host}
                      title={!group.is_host ? "Only the host can change the restaurant" : "Host can change restaurant"}
                      onChange={(e) => {
                        const next = e.target.value;
                        if (group.items.length > 0 && next !== (group.restaurant_id ?? browseRestaurantId)) {
                          setPendingRestSwitch(next);
                        } else {
                          void handleSwitchBrowseRestaurant(next, true, true);
                        }
                      }}
                      className="rounded border border-[#E8E6E1] bg-white px-2.5 py-1 text-xs text-[#141413] disabled:cursor-not-allowed disabled:bg-[#F3F2EE] disabled:text-[#78716C]"
                    >
                      {openRestaurants.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name} ({r.cuisine} · {r.eta_mins}m)
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )
            )}

            {/* Safe menu picker */}
            {group.safe_dishes && (
              <div>
                <p className="mb-2 text-xs font-semibold text-[#1E6F50]">
                  {group.safe_dish_count} dishes safe for everyone at{" "}
                  {group.mode === "OPEN" ? (openRestaurants.find((r) => r.id === browseRestaurantId)?.name ?? browseRestaurantId) : (group.restaurant_name ?? group.restaurant_id)}
                </p>
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {group.safe_dishes.map((d) => {
                    const qty = qtyForActiveMember(d.id);
                    const isDishBusy = dishBusyId === d.id;
                    return (
                      <div
                        key={d.id}
                        className="flex flex-col justify-between rounded-lg border border-[#E8E6E1] bg-white p-3 text-xs"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-semibold text-[#141413]">{d.name}</span>
                            <span className="font-num font-semibold text-[#141413]">₹{d.price}</span>
                          </div>
                          <p className="mt-1 text-[11px] text-[#5C5A55]">
                            {d.diet}
                            {d.is_jain ? " · Jain" : ""} · spice {d.spice_level}/5
                          </p>
                        </div>

                        {group.status === "OPEN" && (
                          <div className="mt-3 flex items-center justify-between border-t border-[#E8E6E1] pt-2">
                            <span className="truncate text-[10px] text-[#5C5A55]">
                              For: {activeMember?.display_name ?? "select member"}
                            </span>
                            {qty > 0 ? (
                              <div className="inline-flex h-7 items-center overflow-hidden rounded border border-[#1E6F50] bg-white">
                                <button
                                  type="button"
                                  disabled={isDishBusy}
                                  onClick={() => void handleSetItemQty(d.id, qty - 1)}
                                  className="flex h-full w-7 items-center justify-center font-semibold text-[#1E6F50] hover:bg-[#EDF6F2]"
                                >
                                  −
                                </button>
                                <span className="font-num min-w-[20px] text-center font-semibold text-[#1E6F50]">
                                  {qty}
                                </span>
                                <button
                                  type="button"
                                  disabled={isDishBusy}
                                  onClick={() => void handleSetItemQty(d.id, qty + 1)}
                                  className="flex h-full w-7 items-center justify-center font-semibold text-[#1E6F50] hover:bg-[#EDF6F2]"
                                >
                                  +
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={isDishBusy || !activeMemberId}
                                onClick={() => void handleSetItemQty(d.id, 1)}
                                className="h-7 rounded border border-[#141413] bg-[#141413] px-3 text-[11px] font-semibold text-white hover:border-[#D94E1F] hover:bg-[#D94E1F] disabled:opacity-50"
                              >
                                {isDishBusy ? "..." : "Add"}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={checkoutConfirmOpen}
        title="Move group bag to your cart?"
        message={`This will lock group ${group?.share_code ?? ""} and merge all items from ${restaurantBags.length} restaurant(s) totaling ₹${group?.total_amount ?? 0} into your cart.`}
        confirmLabel="Move to Cart"
        cancelLabel="Keep editing"
        tone="warning"
        busy={busy}
        onConfirm={() => void handleHostCheckout()}
        onCancel={() => setCheckoutConfirmOpen(false)}
      />

      {pendingRestSwitch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-xl border border-[#E8E6E1] bg-white p-5 shadow-2xl">
            <h3 className="text-sm font-bold text-[#141413]">Change group restaurant?</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[#5C5A55]">
              There are already items in the group bag from{" "}
              <strong className="text-[#141413]">{group?.restaurant_name ?? "the current restaurant"}</strong>.
              Would you like to keep the existing items or clear them when switching?
            </p>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingRestSwitch(null)}
                className="rounded-md border border-[#E8E6E1] bg-white px-3 py-1.5 text-xs font-medium text-[#5C5A55] hover:text-[#141413]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = pendingRestSwitch;
                  setPendingRestSwitch(null);
                  void handleSwitchBrowseRestaurant(next, true, true);
                }}
                className="rounded-md bg-[#1E6F50] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#17573E]"
              >
                Keep Existing &amp; Switch
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = pendingRestSwitch;
                  setPendingRestSwitch(null);
                  void handleSwitchBrowseRestaurant(next, true, false);
                }}
                className="rounded-md bg-[#B91C1C] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#991B1B]"
              >
                Remove Existing &amp; Switch
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
