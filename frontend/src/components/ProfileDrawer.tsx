import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState, type FormEvent } from "react";
import { api } from "../lib/api";
import type { UserDiet, UserProfile } from "../types";

interface ProfileDrawerProps {
  user: UserProfile;
  open: boolean;
  onClose: () => void;
  onUpdated: (user: UserProfile) => void;
  onAccountDeleted: () => void;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const DIETS: Array<{ value: UserDiet; label: string }> = [
  { value: "veg", label: "Veg" },
  { value: "jain", label: "Jain" },
  { value: "eggetarian", label: "Eggetarian" },
  { value: "nonveg", label: "Non-veg" },
];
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

export function ProfileDrawer({ user, open, onClose, onUpdated, onAccountDeleted, onSuccess, onError }: ProfileDrawerProps) {
  const [address, setAddress] = useState(user.address);
  const [city, setCity] = useState(user.city);
  const [diet, setDiet] = useState<UserDiet>(user.diet);
  const [selectedAllergens, setSelectedAllergens] = useState<string[]>(user.allergens);
  const [allergenPicker, setAllergenPicker] = useState("");
  const [showOtherInput, setShowOtherInput] = useState(false);
  const [customAllergenText, setCustomAllergenText] = useState("");
  const [budget, setBudget] = useState(user.budget ? String(user.budget) : "500");
  const [saving, setSaving] = useState(false);
  const [safetyPrompt, setSafetyPrompt] = useState<{ count: number; fields: string[] } | null>(null);
  const [secPanel, setSecPanel] = useState<"none" | "change" | "forgot">("none");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [showSecPw, setShowSecPw] = useState(false);
  const [resetToken, setResetToken] = useState("");
  const [resetStep, setResetStep] = useState<"request" | "confirm">("request");
  const [secBusy, setSecBusy] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    setAddress(user.address);
    setCity(user.city);
    setDiet(user.diet);
    setSelectedAllergens(user.allergens.map((a) => a.toLowerCase()));
    setAllergenPicker("");
    setShowOtherInput(false);
    setCustomAllergenText("");
    setSafetyPrompt(null);
    setSecPanel("none");
    setCurrentPassword("");
    setNewPassword("");
    setConfirmNewPassword("");
    setShowSecPw(false);
    setResetToken("");
    setResetStep("request");
    setDeleteConfirmOpen(false);
    setBudget(user.budget ? String(user.budget) : "500");
  }, [open, user]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) {
        if (safetyPrompt) setSafetyPrompt(null);
        else onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, saving, safetyPrompt, onClose]);

  const addAllergens = (items: string[]) => {
    if (items.length === 0) return;
    setSelectedAllergens((prev) => Array.from(new Set([...prev, ...items])));
  };

  const removeAllergen = (item: string) => {
    setSelectedAllergens((prev) => prev.filter((a) => a !== item));
  };

  const handleAllergenSelect = (val: string) => {
    if (val === "__others__") {
      setShowOtherInput(true);
      setAllergenPicker("__others__");
      return;
    }
    if (val) {
      addAllergens([val]);
    }
    setAllergenPicker("");
  };

  const handleAddCustomAllergen = () => {
    const parsed = parseAllergenInput(customAllergenText);
    if (parsed.length === 0) return;
    addAllergens(parsed);
    setCustomAllergenText("");
  };

  const computeEffectiveAllergens = () => {
    const pendingCustom = parseAllergenInput(customAllergenText);
    return Array.from(new Set([...selectedAllergens, ...pendingCustom]));
  };

  const performSave = async (clearCartFirst: boolean) => {
    setSaving(true);
    try {
      if (clearCartFirst) {
        await api.clearCart();
      }
      const effectiveAllergens = computeEffectiveAllergens();
      const numericBudget = Math.max(50, Number(budget) || 500);
      const res = await api.updateProfile({
        address: address.trim(),
        city: city.trim(),
        diet,
        allergens: effectiveAllergens,
        budget: numericBudget,
      });
      setSafetyPrompt(null);
      onUpdated(res.user);
      onClose();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to update profile");
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async () => {
    if (newPassword.length < 8) {
      onError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmNewPassword) {
      onError("New passwords do not match.");
      return;
    }
    setSecBusy(true);
    try {
      const res = await api.changePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
      setSecPanel("none");
      onSuccess(res.message || "Password updated.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not change password");
    } finally {
      setSecBusy(false);
    }
  };

  const handleForgotRequest = async () => {
    setSecBusy(true);
    try {
      const res = await api.requestPasswordReset(user.email);
      setResetToken(res.token ?? "");
      setResetStep("confirm");
      onSuccess(res.message);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not generate reset token");
    } finally {
      setSecBusy(false);
    }
  };

  const handleForgotReset = async () => {
    if (!resetToken.trim()) {
      onError("Enter the 10-minute reset token first.");
      return;
    }
    if (newPassword.length < 6) {
      onError("New password must be at least 6 characters.");
      return;
    }
    if (newPassword !== confirmNewPassword) {
      onError("New passwords do not match.");
      return;
    }
    setSecBusy(true);
    try {
      await api.resetPasswordWithToken(resetToken.trim(), newPassword);
      onSuccess("Password reset. Please sign in again with your new password.");
      onAccountDeleted();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not reset password");
    } finally {
      setSecBusy(false);
    }
  };

  const handleDeleteAccount = async () => {
    setSecBusy(true);
    try {
      await api.deleteAccount();
      setDeleteConfirmOpen(false);
      onSuccess("Your account has been permanently deleted.");
      onAccountDeleted();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not delete account");
    } finally {
      setSecBusy(false);
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    const effectiveAllergens = computeEffectiveAllergens();
    const nextAllergens = [...effectiveAllergens].map((a) => a.toLowerCase()).sort().join(",");
    const prevAllergens = [...user.allergens].map((a) => a.toLowerCase()).sort().join(",");

    const changedFields: string[] = [];
    if (city.trim().toLowerCase() !== user.city.trim().toLowerCase()) changedFields.push("city");
    if (diet !== user.diet) changedFields.push("diet");
    if (nextAllergens !== prevAllergens) changedFields.push("allergens");

    if (changedFields.length > 0) {
      try {
        const cartRes = await api.cart();
        const itemCount = cartRes.items.reduce((sum, i) => sum + i.quantity, 0);
        if (itemCount > 0) {
          setSafetyPrompt({ count: itemCount, fields: changedFields });
          return;
        }
      } catch {
        // continue if cart fetch fails
      }
    }
    await performSave(false);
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
                  <select
                    value={allergenPicker}
                    onChange={(e) => handleAllergenSelect(e.target.value)}
                    className="w-full rounded-lg border border-[#E6E2DC] bg-[#FAFAF8] px-3 py-2 text-sm text-[#141413] focus:border-[#E85D04] focus:outline-none"
                  >
                    <option value="">Select allergen to block...</option>
                    {DATASET_ALLERGENS.map((a) => (
                      <option key={a} value={a} disabled={selectedAllergens.includes(a)}>
                        {a.replace("_", " ")} {selectedAllergens.includes(a) ? "(added)" : ""}
                      </option>
                    ))}
                    <option value="__others__">Others...</option>
                  </select>

                  {showOtherInput && (
                    <div className="mt-2 flex items-center gap-2">
                      <input
                        value={customAllergenText}
                        onChange={(e) => setCustomAllergenText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            handleAddCustomAllergen();
                          }
                        }}
                        placeholder="Custom allergen(s), comma-separated"
                        className="flex-1 rounded-lg border border-[#E6E2DC] bg-[#FAFAF8] px-3 py-1.5 text-xs text-[#141413] focus:border-[#E85D04] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={handleAddCustomAllergen}
                        className="rounded-lg bg-[#141413] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#E85D04]"
                      >
                        Add
                      </button>
                    </div>
                  )}

                  {selectedAllergens.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {selectedAllergens.map((a) => (
                        <span
                          key={a}
                          className="inline-flex items-center gap-1 rounded-full border border-[#B91C1C]/30 bg-[#FCEEEE] px-2.5 py-0.5 text-xs font-medium text-[#B91C1C]"
                        >
                          <span>{a.replace("_", " ")}</span>
                          <button
                            type="button"
                            aria-label={`Remove ${a}`}
                            onClick={() => removeAllergen(a)}
                            className="ml-0.5 font-bold hover:text-[#7F1D1D]"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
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

            {/* Account & Security Section */}
            <div className="mt-5 border-t border-[#E6E2DC] pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#5C5A55]">
                    Account &amp; Security
                  </h3>
                  <p className="text-[11px] text-[#5C5A55]">{user.email}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSecPanel((p) => (p === "change" ? "none" : "change"));
                      setCurrentPassword("");
                      setNewPassword("");
                      setConfirmNewPassword("");
                    }}
                    className="rounded-md border border-[#E6E2DC] bg-[#FAFAF8] px-2.5 py-1 text-[11px] font-medium text-[#141413] hover:border-[#141413]/40"
                  >
                    Change Password
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSecPanel((p) => (p === "forgot" ? "none" : "forgot"));
                      setNewPassword("");
                      setConfirmNewPassword("");
                    }}
                    className="rounded-md border border-[#B45309]/35 bg-[#FEF6EA] px-2.5 py-1 text-[11px] font-medium text-[#92400E] hover:bg-[#FDEFC8]"
                  >
                    Forgot Password
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteConfirmOpen(true)}
                    className="rounded-md border border-[#B91C1C]/35 bg-[#FCEEEE] px-2.5 py-1 text-[11px] font-semibold text-[#B91C1C] hover:bg-[#B91C1C] hover:text-white"
                  >
                    Delete Account
                  </button>
                </div>
              </div>

              {secPanel === "change" && (
                <div className="mt-3 space-y-2.5 rounded-lg border border-[#E6E2DC] bg-[#FAFAF8] p-3">
                  <p className="text-[11px] font-medium text-[#141413]">
                    Change your password (other logged-in devices will be signed out).
                  </p>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <input
                      type={showSecPw ? "text" : "password"}
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Current password"
                      className="rounded border border-[#E6E2DC] bg-white px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type={showSecPw ? "text" : "password"}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="New password (8+ chars)"
                      className="rounded border border-[#E6E2DC] bg-white px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type={showSecPw ? "text" : "password"}
                      value={confirmNewPassword}
                      onChange={(e) => setConfirmNewPassword(e.target.value)}
                      placeholder="Confirm new password"
                      className="rounded border border-[#E6E2DC] bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-[#5C5A55]">
                      <input type="checkbox" checked={showSecPw} onChange={(e) => setShowSecPw(e.target.checked)} />
                      Show passwords
                    </label>
                    <button
                      type="button"
                      disabled={secBusy}
                      onClick={() => void handleChangePassword()}
                      className="rounded bg-[#141413] px-3 py-1 text-xs font-semibold text-white hover:bg-[#E85D04] disabled:opacity-50"
                    >
                      {secBusy ? "Updating..." : "Update Password"}
                    </button>
                  </div>
                </div>
              )}

              {secPanel === "forgot" && (
                <div className="mt-3 space-y-2.5 rounded-lg border border-[#B45309]/35 bg-[#FEF6EA] p-3">
                  <p className="text-[11px] text-[#92400E]">
                    Request a 10-minute single-use reset token for <strong>{user.email}</strong>.
                    {" "}(Demo mode displays the token here; production sends it by email.)
                  </p>
                  {resetStep === "request" ? (
                    <button
                      type="button"
                      disabled={secBusy}
                      onClick={() => void handleForgotRequest()}
                      className="rounded bg-[#B45309] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#92400E] disabled:opacity-50"
                    >
                      {secBusy ? "Generating token..." : "Send Reset Token"}
                    </button>
                  ) : (
                    <>
                      <input
                        type="text"
                        value={resetToken}
                        onChange={(e) => setResetToken(e.target.value)}
                        placeholder="Reset Token (10-min TTL)"
                        className="w-full rounded border border-[#E6E2DC] bg-white px-2.5 py-1.5 font-mono text-xs"
                      />
                      <div className="grid gap-2 sm:grid-cols-2">
                        <input
                          type={showSecPw ? "text" : "password"}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="At least 6 characters"
                          className="rounded border border-[#E6E2DC] bg-white px-2.5 py-1.5 text-xs"
                        />
                        <input
                          type={showSecPw ? "text" : "password"}
                          value={confirmNewPassword}
                          onChange={(e) => setConfirmNewPassword(e.target.value)}
                          placeholder="Re-enter new password"
                          className="rounded border border-[#E6E2DC] bg-white px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-[#92400E]">
                          <input type="checkbox" checked={showSecPw} onChange={(e) => setShowSecPw(e.target.checked)} />
                          Show passwords
                        </label>
                        <button
                          type="button"
                          disabled={secBusy}
                          onClick={() => void handleForgotReset()}
                          className="rounded bg-[#B45309] px-3 py-1 text-xs font-semibold text-white hover:bg-[#92400E] disabled:opacity-50"
                        >
                          {secBusy ? "Resetting..." : "Reset Password"}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}

      {safetyPrompt && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-[#E6E2DC] bg-white p-5 shadow-2xl">
            <h3 className="text-sm font-bold text-[#141413]">
              Update profile &amp; clear cart?
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[#5C5A55]">
              Changing your profile settings ({safetyPrompt.fields.join(", ")}) will remove{" "}
              <strong className="text-[#141413]">{safetyPrompt.count}</strong> existing item(s)
              from your cart so everything stays safe and in your selected city.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setSafetyPrompt(null)}
                className="rounded-md border border-[#E6E2DC] bg-white px-3 py-1.5 text-xs font-medium text-[#5C5A55] hover:text-[#141413]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void performSave(true)}
                className="rounded-md bg-[#B91C1C] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#991B1B] disabled:opacity-50"
              >
                Update &amp; clear cart
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteConfirmOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-[#B91C1C]/35 bg-white p-5 shadow-2xl">
            <h3 className="text-sm font-bold text-[#B91C1C]">
              Delete account permanently?
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[#5C5A55]">
              This will permanently remove your profile (<strong>{user.email}</strong>), saved cart,
              order history, and all active sessions. <strong>This action cannot be undone.</strong>
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                disabled={secBusy}
                onClick={() => setDeleteConfirmOpen(false)}
                className="rounded-md border border-[#E6E2DC] bg-white px-3 py-1.5 text-xs font-medium text-[#5C5A55] hover:text-[#141413]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={secBusy}
                onClick={() => void handleDeleteAccount()}
                className="rounded-md bg-[#B91C1C] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#991B1B] disabled:opacity-50"
              >
                {secBusy ? "Deleting..." : "Yes, delete my account"}
              </button>
            </div>
          </div>
        </div>
      )}
    </AnimatePresence>
  );
}
