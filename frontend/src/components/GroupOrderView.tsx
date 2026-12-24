import { useState, type FormEvent } from "react";
import { api } from "../lib/api";
import type { GroupOrder, UserDiet, UserProfile } from "../types";

interface GroupOrderViewProps {
  user: UserProfile;
  initialShareCode?: string;
  onError: (msg: string) => void;
}

const ALLERGENS = ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"];

export function GroupOrderView({ user, initialShareCode, onError }: GroupOrderViewProps) {
  const [group, setGroup] = useState<GroupOrder | null>(null);
  const [shareInput, setShareInput] = useState(initialShareCode ?? "");
  const [restaurantId, setRestaurantId] = useState("R001");
  const [displayName, setDisplayName] = useState("");
  const [diet, setDiet] = useState<UserDiet>("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const handleCreate = async () => {
    setBusy(true);
    try {
      const res = await api.createGroup(user.city, restaurantId || undefined);
      setGroup(res.group);
      setShareInput(res.group.share_code);
      window.history.replaceState({}, "", `/group/${res.group.share_code}`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not create group order");
    } finally {
      setBusy(false);
    }
  };

  const handleLoad = async (e: FormEvent) => {
    e.preventDefault();
    if (!shareInput.trim()) return;
    setBusy(true);
    try {
      const res = await api.getGroup(shareInput.trim());
      setGroup(res.group);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Group not found");
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async (e: FormEvent) => {
    e.preventDefault();
    if (!group || !displayName.trim()) return;
    setBusy(true);
    try {
      const res = await api.joinGroup(group.share_code, { displayName, diet, allergens });
      setGroup(res.group);
      setDisplayName("");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not join group");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-lg border border-[#E8E6E1] bg-white p-5">
          <h2 className="text-sm font-semibold text-[#141413]">Start a Group Order</h2>
          <p className="mt-1 text-xs text-[#57534E]">
            Generates a shareable link with union-allergen and strictest-diet filtering.
          </p>
          <div className="mt-4 flex gap-2">
            <input
              value={restaurantId}
              onChange={(e) => setRestaurantId(e.target.value)}
              placeholder="Restaurant ID (e.g. R001)"
              className="font-num flex-1 rounded border border-[#E8E6E1] bg-[#FAFAF8] px-3 py-2 text-xs"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCreate()}
              className="rounded bg-[#D94E1F] px-4 py-2 text-xs font-medium text-white hover:bg-[#C2441A]"
            >
              Create Link
            </button>
          </div>
        </div>

        <form onSubmit={handleLoad} className="rounded-lg border border-[#E8E6E1] bg-white p-5">
          <h2 className="text-sm font-semibold text-[#141413]">Open Existing Group</h2>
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
              className="rounded bg-[#141413] px-4 py-2 text-xs font-medium text-white"
            >
              Load
            </button>
          </div>
        </form>
      </div>

      {group && (
        <div className="space-y-5 rounded-lg border border-[#E8E6E1] bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8E6E1] pb-4">
            <div>
              <p className="text-xs text-[#57534E]">Shareable Link</p>
              <p className="font-num text-sm font-semibold text-[#141413]">
                /group/{group.share_code}
              </p>
            </div>
            <div className="flex flex-wrap gap-2 text-xs">
              <span className="rounded border border-[#1E6F50]/30 bg-[#1E6F50]/10 px-2.5 py-1 font-medium text-[#1E6F50]">
                Strictest diet: {group.strictest_diet.toUpperCase()}
              </span>
              <span className="rounded border border-[#B91C1C]/30 bg-[#B91C1C]/10 px-2.5 py-1 font-medium text-[#B91C1C]">
                Union allergens:{" "}
                {group.union_allergens.length > 0 ? group.union_allergens.join(", ") : "none"}
              </span>
            </div>
          </div>

          <form onSubmit={handleJoin} className="grid gap-3 rounded border border-[#E8E6E1] bg-[#FAFAF8] p-4 sm:grid-cols-3">
            <input
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Friend's name"
              className="rounded border border-[#E8E6E1] bg-white px-3 py-1.5 text-xs"
            />
            <select
              value={diet}
              onChange={(e) => setDiet(e.target.value as UserDiet)}
              className="rounded border border-[#E8E6E1] bg-white px-3 py-1.5 text-xs"
            >
              <option value="jain">jain</option>
              <option value="veg">veg</option>
              <option value="eggetarian">eggetarian</option>
              <option value="nonveg">nonveg</option>
            </select>
            <button
              type="submit"
              disabled={busy}
              className="rounded bg-[#141413] px-3 py-1.5 text-xs font-medium text-white"
            >
              Add Member Constraints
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
                    className={`rounded border px-2 py-0.5 text-[11px] ${
                      active
                        ? "border-[#B91C1C] bg-[#B91C1C]/10 text-[#B91C1C]"
                        : "border-[#E8E6E1] bg-white text-[#57534E]"
                    }`}
                  >
                    {a}
                  </button>
                );
              })}
            </div>
          </form>

          {group.safe_dishes && (
            <div>
              <p className="mb-2 text-xs font-semibold text-[#1E6F50]">
                {group.safe_dish_count} dishes safe for everyone at {group.restaurant_id}
              </p>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {group.safe_dishes.map((d) => (
                  <div key={d.id} className="rounded border border-[#E8E6E1] px-3 py-2 text-xs">
                    <div className="flex justify-between">
                      <span className="font-medium text-[#141413]">{d.name}</span>
                      <span className="font-num">₹{d.price}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
