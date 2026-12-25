import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState, type FormEvent } from "react";
import { api } from "../lib/api";
import type { UserDiet, UserProfile } from "../types";

interface ProfileDrawerProps {
  user: UserProfile;
  open: boolean;
  onClose: () => void;
  onUpdated: (user: UserProfile) => void;
  onError: (msg: string) => void;
}

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const DIETS: Array<{ value: UserDiet; label: string }> = [
  { value: "veg", label: "Veg" },
  { value: "jain", label: "Jain" },
  { value: "eggetarian", label: "Eggetarian" },
  { value: "nonveg", label: "Non-veg" },
];
const QUICK_ALLERGENS = [
  "peanut",
  "dairy",
  "tree_nut",
  "gluten",
  "soy",
  "egg",
  "shellfish",
  "sesame",
];

function parseAllergenInput(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(",")
        .map((part) => part.trim().toLowerCase().replace(/[\s-]+/g, "_"))
        .filter(Boolean),
    ),
  );
}

export function ProfileDrawer({ user, open, onClose, onUpdated, onError }: ProfileDrawerProps) {
  const [address, setAddress] = useState(user.address);
  const [city, setCity] = useState(user.city);
  const [diet, setDiet] = useState<UserDiet>(user.diet);
  const [allergensInput, setAllergensInput] = useState(user.allergens.join(", "));
  const [budget, setBudget] = useState(user.budget ? String(user.budget) : "500");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setAddress(user.address);
    setCity(user.city);
    setDiet(user.diet);
    setAllergensInput(user.allergens.join(", "));
    setBudget(user.budget ? String(user.budget) : "500");
  }, [open, user]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, saving, onClose]);

  const parsedAllergens = parseAllergenInput(allergensInput);

  const toggleAllergen = (chip: string) => {
    const current = parseAllergenInput(allergensInput);
    const next = current.includes(chip)
      ? current.filter((a) => a !== chip)
      : [...current, chip];
    setAllergensInput(next.join(", "));
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const numericBudget = Math.max(50, Number(budget) || 500);
      const res = await api.updateProfile({
        address: address.trim(),
        city: city.trim(),
        diet,
        allergens: parseAllergenInput(allergensInput),
        budget: numericBudget,
      });
      onUpdated(res.user);
      onClose();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to update profile");
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => {
              if (!saving) onClose();
            }}
            className="absolute inset-0 bg-[#141413]/35 backdrop-blur-[1px]"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
            className="relative z-10 w-full max-w-2xl rounded-2xl border border-[#E6E2DC] bg-white p-5 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[#E6E2DC] pb-3">
              <div>
                <h2 className="text-base font-semibold text-[#141413]">
                  Profile &amp; Safety Firewall
                </h2>
                <p className="text-[11px] text-[#5C5A55]">
                  Changes apply immediately across Browse Menu, Cart, and Genie.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-[#E6E2DC] px-2.5 py-1 text-xs text-[#5C5A55] hover:text-[#141413]"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleSave} className="mt-4 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#5C5A55]">
                  Delivery address
                </label>
                <input
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Your delivery address"
                  className="w-full rounded-lg border border-[#E6E2DC] bg-[#FAFAF8] px-3 py-2 text-sm text-[#141413] focus:border-[#E85D04] focus:outline-none"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#5C5A55]">City</label>
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full rounded-lg border border-[#E6E2DC] bg-[#FAFAF8] px-3 py-2 text-sm"
                  >
                    {CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#5C5A55]">Diet</label>
                  <select
                    value={diet}
                    onChange={(e) => setDiet(e.target.value as UserDiet)}
                    className="w-full rounded-lg border border-[#E6E2DC] bg-[#FAFAF8] px-3 py-2 text-sm"
                  >
                    {DIETS.map((d) => (
                      <option key={d.value} value={d.value}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#5C5A55]">
                    Allergens
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_ALLERGENS.map((a) => {
                      const active = parsedAllergens.includes(a);
                      return (
                        <button
                          key={a}
                          type="button"
                          onClick={() => toggleAllergen(a)}
                          className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                            active
                              ? "border-[#E85D04] bg-[#E85D04] text-white"
                              : "border-[#E6E2DC] bg-white text-[#5C5A55] hover:border-[#E85D04]"
                          }`}
                        >
                          {a.replace("_", " ")}
                        </button>
                      );
                    })}
                  </div>
                  <input
                    value={allergensInput}
                    onChange={(e) => setAllergensInput(e.target.value)}
                    placeholder="Tap chips above or type custom (comma-separated)"
                    className="mt-2 w-full rounded-lg border border-[#E6E2DC] bg-[#FAFAF8] px-3 py-2 text-xs text-[#141413] focus:border-[#E85D04] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#5C5A55]">
                    Default budget (₹)
                  </label>
                  <input
                    type="number"
                    min={50}
                    value={budget}
                    onChange={(e) => setBudget(e.target.value)}
                    className="font-num w-full rounded-lg border border-[#E6E2DC] bg-[#FAFAF8] px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="w-full rounded-lg bg-[#E85D04] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#C2410C] disabled:opacity-50"
                >
                  {saving ? "Saving..." : "Save Profile"}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
