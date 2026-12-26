import { useEffect, useState } from "react";
import { api } from "../lib/api";
import type { Cart, CartRestaurantGroup, OrderPreview } from "../types";
import { ConfirmDialog } from "./ConfirmDialog";

interface CartDrawerProps {
  cart: Cart;
  highlighted?: boolean;
  focusedRestId?: string | null;
  onFocusRestChange?: (restId: string | null) => void;
  onCartUpdated: () => void;
  onOrderPlaced: (orderId: string) => void;
  onError: (msg: string) => void;
  onSuccess: (msg: string) => void;
}

const HIGH_VALUE_THRESHOLD = 2000;

export function CartDrawer({
  cart,
  highlighted = false,
  focusedRestId,
  onFocusRestChange,
  onCartUpdated,
  onOrderPlaced,
  onError,
  onSuccess,
}: CartDrawerProps) {
  const [internalFocusId, setInternalFocusId] = useState<string | "ALL" | null>(null);
  const [preview, setPreview] = useState<OrderPreview | null>(null);
  const [reconfirmed, setReconfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const groups = cart.restaurants ?? [];
  const activeFocus = focusedRestId !== undefined ? focusedRestId : internalFocusId;

  const setFocus = (next: string | "ALL" | null) => {
    setInternalFocusId(next);
    if (onFocusRestChange) {
      onFocusRestChange(next === "ALL" ? "ALL" : next);
    }
    setPreview(null);
    setReconfirmed(false);
  };

  // Default to the latest restaurant (groups[0]) when cart changes
  useEffect(() => {
    if (groups.length === 0) {
      setInternalFocusId(null);
      setPreview(null);
      setReconfirmed(false);
      return;
    }
    if (activeFocus === "ALL") return;
    if (!activeFocus || !groups.some((g) => g.restaurant_id === activeFocus)) {
      setInternalFocusId(groups[0]!.restaurant_id);
      setPreview(null);
      setReconfirmed(false);
    }
  }, [groups, activeFocus]);

  const isAllMode = activeFocus === "ALL";
  const activeGroup: CartRestaurantGroup | null = isAllMode
    ? null
    : groups.find((g) => g.restaurant_id === activeFocus) ?? groups[0] ?? null;

  const visibleTotal = isAllMode
    ? cart.grand_total_amount || cart.total_amount
    : activeGroup?.subtotal ?? 0;

  // STRICT RULE: show high-value warning ONLY when the focused restaurant (or any single restaurant in All mode) exceeds 2000
  const highValueGroups = groups.filter((g) => g.subtotal > HIGH_VALUE_THRESHOLD);
  const showHighValueWarning = isAllMode
    ? highValueGroups.length > 0
    : Boolean(activeGroup && activeGroup.subtotal > HIGH_VALUE_THRESHOLD);
  const previewDisabled =
    busy ||
    !activeGroup ||
    !activeGroup.is_open ||
    (showHighValueWarning && !reconfirmed);

  const handleQty = async (dishId: string, qty: number) => {
    setBusy(true);
    try {
      await api.updateCartQty(dishId, Math.max(0, qty));
      setPreview(null);
      setReconfirmed(false);
      onCartUpdated();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not update cart");
    } finally {
      setBusy(false);
    }
  };

  const handleClearConfirmed = async () => {
    setBusy(true);
    try {
      if (isAllMode || !activeGroup) {
        await api.clearCart();
        onSuccess("Cart cleared");
      } else {
        await api.clearCart(activeGroup.restaurant_id);
        onSuccess(`Cleared ${activeGroup.restaurant_name}`);
      }
      setPreview(null);
      setReconfirmed(false);
      setConfirmClearOpen(false);
      onCartUpdated();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not clear cart");
    } finally {
      setBusy(false);
    }
  };

  const handlePreview = async () => {
    if (!activeGroup) return;
    if (showHighValueWarning && !reconfirmed) return;
    setBusy(true);
    try {
      const res = await api.previewOrder(
        showHighValueWarning ? reconfirmed : false,
        activeGroup.restaurant_id,
      );
      setPreview(res);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Preview rejected");
    } finally {
      setBusy(false);
    }
  };

  const handlePlaceAll = async () => {
    if (groups.length === 0) return;
    if (showHighValueWarning && !reconfirmed) return;
    setBusy(true);
    const placedIds: string[] = [];
    const failed: string[] = [];
    try {
      for (const g of groups) {
        if (!g.is_open) {
          failed.push(`${g.restaurant_name} (closed)`);
          continue;
        }
        try {
          const isHv = g.subtotal > HIGH_VALUE_THRESHOLD;
          const prev = await api.previewOrder(isHv ? reconfirmed : false, g.restaurant_id);
          const { order } = await api.placeOrder(
            prev.confirmation_id,
            isHv ? reconfirmed : false,
          );
          placedIds.push(order.id);
        } catch (err) {
          failed.push(`${g.restaurant_name}: ${err instanceof Error ? err.message : "failed"}`);
        }
      }
      setPreview(null);
      setReconfirmed(false);
      onCartUpdated();
      if (placedIds.length > 0) {
        onSuccess(
          `Placed ${placedIds.length} order${placedIds.length === 1 ? "" : "s"} across restaurants!${
            failed.length > 0 ? ` (Skipped: ${failed.join(", ")})` : ""
          }`,
        );
        onOrderPlaced(placedIds[0]!);
      } else {
        onError(`Could not place orders: ${failed.join(", ")}`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handlePlace = async () => {
    if (!preview) return;
    const needsReconfirm = preview.total_amount > HIGH_VALUE_THRESHOLD;
    if (needsReconfirm && !reconfirmed) return;
    setBusy(true);
    try {
      const { order } = await api.placeOrder(
        preview.confirmation_id,
        needsReconfirm ? reconfirmed : false,
      );
      setPreview(null);
      setReconfirmed(false);
      onCartUpdated();
      onSuccess(`Order placed at ${order.restaurant_name ?? order.restaurant_id}`);
      onOrderPlaced(order.id);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Order placement failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <aside
        id="cart-drawer"
        className={`rounded-2xl border bg-white p-5 transition-all duration-300 ${
          highlighted
            ? "border-[#E85D04] ring-2 ring-[#E85D04]/20 shadow-md"
            : "border-[#E6E2DC]"
        }`}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-2 pb-3">
          <div>
            <h2 className="font-editorial text-xl font-bold leading-tight text-[#141413]">
              Your Cart
            </h2>
            {groups.length > 0 && (
              <p className="mt-0.5 text-xs font-medium text-[#E85D04]">
                {isAllMode
                  ? `Showing all ${groups.length} restaurants`
                  : `From: ${activeGroup?.restaurant_name ?? ""}`}
                {!isAllMode && activeGroup && !activeGroup.is_open && (
                  <span className="ml-2 rounded bg-[#FCEEEE] px-1.5 py-0.5 text-[10px] font-semibold text-[#B91C1C]">
                    Closed
                  </span>
                )}
              </p>
            )}
          </div>
          {groups.length > 0 && cart.item_count > 0 && (
            <span className="font-num rounded-md border border-[#E6E2DC] bg-[#FAFAF8] px-2 py-0.5 text-[10px] font-semibold text-[#5C5A55]">
              {cart.item_count} item{cart.item_count === 1 ? "" : "s"}
            </span>
          )}
        </div>

        {groups.length === 0 ? (
          <div className="py-10 text-center">
            <p className="text-xs font-medium text-[#5C5A55]">Your cart is empty</p>
            <p className="mt-1 text-[11px] text-[#78716C]">
              Tap Add on any dish or ask Genie to build your meal.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Multi-restaurant pill selector */}
            <div className="rounded-xl border border-[#E6E2DC] bg-[#FAFAF8] p-3">
              <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-[#5C5A55]">
                Restaurants in your cart (tap to focus):
              </p>
              <div className="flex flex-wrap gap-2">
                {groups.map((g) => {
                  const selected = !isAllMode && activeGroup?.restaurant_id === g.restaurant_id;
                  return (
                    <button
                      key={g.restaurant_id}
                      type="button"
                      onClick={() => setFocus(g.restaurant_id)}
                      className={`font-num rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                        selected
                          ? "border-[#E85D04] bg-[#E85D04] text-white shadow-sm"
                          : "border-[#E6E2DC] bg-white text-[#141413] hover:border-[#E85D04]/60"
                      }`}
                    >
                      {g.restaurant_name} · ₹{g.subtotal}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setFocus("ALL")}
                  className={`font-num rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    isAllMode
                      ? "border-[#141413] bg-[#141413] text-white"
                      : "border-[#E6E2DC] bg-white text-[#5C5A55] hover:border-[#141413]/40"
                  }`}
                >
                  All ({cart.item_count})
                </button>
              </div>
            </div>

            {/* Dish rows */}
            {isAllMode ? (
              <div className="space-y-4">
                {groups.map((g) => (
                  <div key={g.restaurant_id} className="space-y-1">
                    <div className="flex items-center justify-between border-b border-[#E6E2DC] pb-1">
                      <span className="text-xs font-semibold text-[#E85D04]">
                        {g.restaurant_name}
                      </span>
                      <button
                        type="button"
                        onClick={() => setFocus(g.restaurant_id)}
                        className="text-[11px] font-semibold text-[#141413] underline hover:text-[#E85D04]"
                      >
                        Focus &amp; Checkout (₹{g.subtotal})
                      </button>
                    </div>
                    <ul className="divide-y divide-[#E6E2DC]/60">
                      {g.items.map((item) => (
                        <li
                          key={item.dish_id}
                          className="flex items-center justify-between gap-3 py-2.5"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-[#141413]">
                              {item.name}
                            </p>
                            <p className="font-num text-[11px] text-[#1E6F50]">
                              Verified safe · ₹{item.price} each
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-3">
                            <div className="inline-flex h-8 items-center overflow-hidden rounded-lg border border-[#F3B08A] bg-[#FFF8F4]">
                              <button
                                type="button"
                                disabled={busy}
                                aria-label={`Decrease quantity of ${item.name}`}
                                onClick={() => void handleQty(item.dish_id, item.quantity - 1)}
                                className="flex h-full w-7 items-center justify-center text-sm font-semibold text-[#E85D04] hover:bg-[#FFEBE0] disabled:opacity-50"
                              >
                                −
                              </button>
                              <span className="font-num min-w-[22px] text-center text-xs font-semibold text-[#141413]">
                                {item.quantity}
                              </span>
                              <button
                                type="button"
                                disabled={busy}
                                aria-label={`Increase quantity of ${item.name}`}
                                onClick={() => void handleQty(item.dish_id, item.quantity + 1)}
                                className="flex h-full w-7 items-center justify-center text-sm font-semibold text-[#E85D04] hover:bg-[#FFEBE0] disabled:opacity-50"
                              >
                                +
                              </button>
                            </div>
                            <span className="font-num min-w-[52px] text-right text-sm font-semibold text-[#141413]">
                              ₹{item.line_total}
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            ) : (
              activeGroup && (
                <ul className="divide-y divide-[#E6E2DC]">
                  {activeGroup.items.map((item) => (
                    <li
                      key={item.dish_id}
                      className="flex items-center justify-between gap-3 py-3"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-[#141413]">{item.name}</p>
                        <p className="font-num mt-0.5 text-[11px] text-[#1E6F50]">
                          Verified safe · ₹{item.price} each
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        <div className="inline-flex h-8 items-center overflow-hidden rounded-lg border border-[#F3B08A] bg-[#FFF8F4]">
                          <button
                            type="button"
                            disabled={busy}
                            aria-label={`Decrease quantity of ${item.name}`}
                            onClick={() => void handleQty(item.dish_id, item.quantity - 1)}
                            className="flex h-full w-7 items-center justify-center text-sm font-semibold text-[#E85D04] hover:bg-[#FFEBE0] disabled:opacity-50"
                          >
                            −
                          </button>
                          <span className="font-num min-w-[22px] text-center text-xs font-semibold text-[#141413]">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            disabled={busy}
                            aria-label={`Increase quantity of ${item.name}`}
                            onClick={() => void handleQty(item.dish_id, item.quantity + 1)}
                            className="flex h-full w-7 items-center justify-center text-sm font-semibold text-[#E85D04] hover:bg-[#FFEBE0] disabled:opacity-50"
                          >
                            +
                          </button>
                        </div>
                        <span className="font-num min-w-[52px] text-right text-sm font-semibold text-[#141413]">
                          ₹{item.line_total}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )
            )}

            {/* Total Row */}
            <div className="flex items-center justify-between border-t border-[#E6E2DC] pt-3">
              <span className="text-sm text-[#5C5A55]">
                {isAllMode ? "Combined Total" : "Restaurant Total"}
              </span>
              <span className="font-num text-2xl font-bold text-[#141413]">
                ₹{visibleTotal}
              </span>
            </div>

            {/* High-value warning: STRICTLY hidden unless focused restaurant subtotal > 2000 */}
            {showHighValueWarning && (
              <div className="space-y-2 rounded-xl border border-[#F0D39A] bg-[#FEF9EE] p-3 text-xs text-[#9A5B06]">
                <p className="flex items-center gap-1.5 font-semibold">
                  <span aria-hidden="true">⚠</span>
                  High-value order (&gt; ₹2,000)
                </p>
                <label className="flex cursor-pointer items-center gap-2 text-[#141413]">
                  <input
                    type="checkbox"
                    checked={reconfirmed}
                    onChange={(e) => setReconfirmed(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#E85D04]"
                  />
                  <span>I explicitly reconfirm placing this order over ₹2,000</span>
                </label>
              </div>
            )}

            {/* Action buttons */}
            {isAllMode ? (
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  disabled={busy || (showHighValueWarning && !reconfirmed)}
                  onClick={() => void handlePlaceAll()}
                  className="flex-1 rounded-xl bg-[#E85D04] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#CF5203] disabled:cursor-not-allowed disabled:bg-[#F4B48C]"
                >
                  {busy
                    ? "Placing all orders..."
                    : `Place All Orders (${groups.length} restaurant${groups.length === 1 ? "" : "s"} · ₹${visibleTotal})`}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmClearOpen(true)}
                  className="rounded-xl border border-[#E6E2DC] bg-white px-4 py-3 text-sm font-medium text-[#141413] hover:border-[#B91C1C]/40 hover:text-[#B91C1C] disabled:opacity-50"
                >
                  Clear
                </button>
              </div>
            ) : !preview ? (
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  disabled={previewDisabled}
                  onClick={() => void handlePreview()}
                  className="flex-1 rounded-xl bg-[#E85D04] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#CF5203] disabled:cursor-not-allowed disabled:bg-[#F4B48C]"
                >
                  {busy ? "Preparing preview..." : "Preview Order"}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmClearOpen(true)}
                  className="rounded-xl border border-[#E6E2DC] bg-white px-4 py-3 text-sm font-medium text-[#141413] hover:border-[#B91C1C]/40 hover:text-[#B91C1C] disabled:opacity-50"
                >
                  Clear
                </button>
              </div>
            ) : (
              <div className="space-y-2.5 rounded-xl border border-[#1E6F50]/30 bg-[#EDF6F2] p-3.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#1E6F50]">
                    Receipt · {preview.confirmation_id.slice(0, 14)}
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setPreview(null);
                      setReconfirmed(false);
                    }}
                    className="text-xs font-medium text-[#5C5A55] hover:text-[#141413]"
                  >
                    Edit
                  </button>
                </div>
                <p className="font-num text-[11px] text-[#5C5A55]">
                  Expires{" "}
                  {new Date(preview.expires_at).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}{" "}
                  · ETA {preview.eta_mins}m
                </p>
                <button
                  type="button"
                  disabled={busy || (preview.total_amount > HIGH_VALUE_THRESHOLD && !reconfirmed)}
                  onClick={() => void handlePlace()}
                  className="w-full rounded-xl bg-[#E85D04] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#CF5203] disabled:cursor-not-allowed disabled:bg-[#F4B48C]"
                >
                  {busy ? "Placing order..." : `Place Order (₹${preview.total_amount})`}
                </button>
              </div>
            )}
          </div>
        )}
      </aside>

      <ConfirmDialog
        open={confirmClearOpen}
        title={isAllMode ? "Clear entire cart?" : "Clear this restaurant from cart?"}
        message={
          isAllMode
            ? `All ${cart.item_count} item(s) across ${groups.length} restaurant(s) will be removed.`
            : `All ${activeGroup?.item_count ?? 0} item(s) from ${activeGroup?.restaurant_name ?? "this restaurant"} will be removed.`
        }
        confirmLabel="Clear"
        cancelLabel="Keep items"
        tone="danger"
        busy={busy}
        onConfirm={() => void handleClearConfirmed()}
        onCancel={() => setConfirmClearOpen(false)}
      />
    </>
  );
}
