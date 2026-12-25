import { useEffect, useState } from "react";
import { api } from "../lib/api";
import type { Cart, CartRestaurantGroup, OrderPreview } from "../types";
import { ConfirmDialog } from "./ConfirmDialog";

interface CartDrawerProps {
  cart: Cart;
  highlighted?: boolean;
  onCartUpdated: () => void;
  onOrderPlaced: (orderId: string) => void;
  onError: (msg: string) => void;
  onSuccess: (msg: string) => void;
}

const HIGH_VALUE_THRESHOLD = 2000;

export function CartDrawer({
  cart,
  highlighted = false,
  onCartUpdated,
  onOrderPlaced,
  onError,
  onSuccess,
}: CartDrawerProps) {
  const [previewByRest, setPreviewByRest] = useState<Record<string, OrderPreview>>({});
  const [reconfirmByRest, setReconfirmByRest] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [confirmClearTarget, setConfirmClearTarget] = useState<CartRestaurantGroup | "ALL" | null>(
    null,
  );

  const groups = cart.restaurants ?? [];

  // Prune stale previews if a restaurant is removed from the cart
  useEffect(() => {
    const activeIds = new Set(groups.map((g) => g.restaurant_id));
    setPreviewByRest((prev) => {
      const next: Record<string, OrderPreview> = {};
      for (const [id, val] of Object.entries(prev)) {
        if (activeIds.has(id)) next[id] = val;
      }
      return Object.keys(next).length === Object.keys(prev).length ? prev : next;
    });
    setReconfirmByRest((prev) => {
      const next: Record<string, boolean> = {};
      for (const [id, val] of Object.entries(prev)) {
        if (activeIds.has(id)) next[id] = val;
      }
      return Object.keys(next).length === Object.keys(prev).length ? prev : next;
    });
  }, [groups]);

  const invalidateRestaurantPreview = (restaurantId: string) => {
    setPreviewByRest((prev) => {
      if (!(restaurantId in prev)) return prev;
      const next = { ...prev };
      delete next[restaurantId];
      return next;
    });
    setReconfirmByRest((prev) => ({ ...prev, [restaurantId]: false }));
  };

  const handleQty = async (restaurantId: string, dishId: string, qty: number) => {
    setBusy(true);
    try {
      await api.updateCartQty(dishId, Math.max(0, qty));
      invalidateRestaurantPreview(restaurantId);
      onCartUpdated();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not update cart");
    } finally {
      setBusy(false);
    }
  };

  const handleClearConfirmed = async () => {
    if (!confirmClearTarget) return;
    setBusy(true);
    try {
      if (confirmClearTarget === "ALL") {
        await api.clearCart();
        setPreviewByRest({});
        setReconfirmByRest({});
        onSuccess("Cart cleared");
      } else {
        await api.clearCart(confirmClearTarget.restaurant_id);
        invalidateRestaurantPreview(confirmClearTarget.restaurant_id);
        onSuccess(`Removed ${confirmClearTarget.restaurant_name} from cart`);
      }
      setConfirmClearTarget(null);
      onCartUpdated();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not clear cart");
    } finally {
      setBusy(false);
    }
  };

  const handlePreview = async (group: CartRestaurantGroup) => {
    const isHighValue = group.subtotal > HIGH_VALUE_THRESHOLD;
    const isReconfirmed = Boolean(reconfirmByRest[group.restaurant_id]);
    if (isHighValue && !isReconfirmed) return;

    setBusy(true);
    try {
      const res = await api.previewOrder(isHighValue ? isReconfirmed : false, group.restaurant_id);
      setPreviewByRest((prev) => ({ ...prev, [group.restaurant_id]: res }));
    } catch (err) {
      onError(err instanceof Error ? err.message : "Preview rejected");
    } finally {
      setBusy(false);
    }
  };

  const handlePlace = async (group: CartRestaurantGroup) => {
    const preview = previewByRest[group.restaurant_id];
    if (!preview) return;
    const isHighValue = preview.total_amount > HIGH_VALUE_THRESHOLD;
    const isReconfirmed = Boolean(reconfirmByRest[group.restaurant_id]);
    if (isHighValue && !isReconfirmed) return;

    setBusy(true);
    try {
      const { order } = await api.placeOrder(
        preview.confirmation_id,
        isHighValue ? isReconfirmed : false,
      );
      invalidateRestaurantPreview(group.restaurant_id);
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
        className={`rounded-lg border bg-white p-4 transition-all duration-300 ${
          highlighted
            ? "border-[#D94E1F] ring-2 ring-[#D94E1F]/25 shadow-md"
            : "border-[#E8E6E1]"
        }`}
      >
        <div className="flex items-center justify-between border-b border-[#E8E6E1] pb-3">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-[#141413]">Your Cart</h2>
            {cart.item_count > 0 && (
              <span className="font-num rounded-full bg-[#F3F2EE] px-2 py-0.5 text-[10px] font-semibold text-[#5C5A55]">
                {cart.item_count} {cart.item_count === 1 ? "item" : "items"}
              </span>
            )}
          </div>
          {groups.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmClearTarget("ALL")}
              className="text-xs font-medium text-[#5C5A55] transition-colors hover:text-[#B91C1C] disabled:opacity-50"
            >
              Clear Cart
            </button>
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
          <div className="mt-3 space-y-4">
            {groups.map((group) => {
              const preview = previewByRest[group.restaurant_id];
              // High-value warning strictly checks THIS restaurant's subtotal, never combined total
              const isHighValue = group.subtotal > HIGH_VALUE_THRESHOLD;
              const isReconfirmed = Boolean(reconfirmByRest[group.restaurant_id]);
              const previewHighValue = preview
                ? preview.total_amount > HIGH_VALUE_THRESHOLD
                : false;

              return (
                <div
                  key={group.restaurant_id}
                  className="rounded-lg border border-[#E8E6E1] bg-[#FAFAF8] p-3"
                >
                  <div className="flex items-start justify-between gap-2 border-b border-[#E8E6E1] pb-2">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-[#141413]">
                        {group.restaurant_name}
                        {!group.is_open && (
                          <span className="ml-1.5 rounded bg-[#FCEEEE] px-1.5 py-0.5 text-[9px] font-semibold text-[#B91C1C]">
                            Closed
                          </span>
                        )}
                      </p>
                      <p className="font-num mt-0.5 text-[10px] text-[#5C5A55]">
                        {group.item_count} {group.item_count === 1 ? "item" : "items"} · ETA{" "}
                        {group.eta_mins}m
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="font-num text-xs font-bold text-[#141413]">
                        ₹{group.subtotal}
                      </span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirmClearTarget(group)}
                        aria-label={`Remove all items from ${group.restaurant_name}`}
                        className="text-[11px] text-[#78716C] hover:text-[#B91C1C]"
                      >
                        ✕
                      </button>
                    </div>
                  </div>

                  <ul className="divide-y divide-[#E8E6E1]/70">
                    {group.items.map((item) => (
                      <li
                        key={item.dish_id}
                        className="flex items-center justify-between gap-2 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium text-[#141413]">{item.name}</p>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-[#78716C]">
                            <span
                              className={`rounded px-1 py-0.2 font-semibold uppercase ${
                                item.diet === "veg"
                                  ? "bg-[#EDF6F2] text-[#1E6F50]"
                                  : item.diet === "egg"
                                    ? "bg-[#FEF6EA] text-[#B45309]"
                                    : "bg-[#FCEEEE] text-[#B91C1C]"
                              }`}
                            >
                              {item.diet}
                            </span>
                            {item.is_jain && (
                              <span className="rounded bg-[#EDF6F2] px-1 font-semibold text-[#1E6F50]">
                                Jain
                              </span>
                            )}
                            <span className="font-num">₹{item.price}</span>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <div className="inline-flex h-6 items-center overflow-hidden rounded border border-[#1E6F50] bg-white">
                            <button
                              type="button"
                              disabled={busy}
                              aria-label={`Decrease quantity of ${item.name}`}
                              onClick={() =>
                                void handleQty(group.restaurant_id, item.dish_id, item.quantity - 1)
                              }
                              className="flex h-full w-6 items-center justify-center text-[11px] font-semibold text-[#1E6F50] hover:bg-[#EDF6F2] disabled:opacity-50"
                            >
                              −
                            </button>
                            <span className="font-num min-w-[20px] text-center text-[11px] font-semibold text-[#1E6F50]">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              disabled={busy}
                              aria-label={`Increase quantity of ${item.name}`}
                              onClick={() =>
                                void handleQty(group.restaurant_id, item.dish_id, item.quantity + 1)
                              }
                              className="flex h-full w-6 items-center justify-center text-[11px] font-semibold text-[#1E6F50] hover:bg-[#EDF6F2] disabled:opacity-50"
                            >
                              +
                            </button>
                          </div>
                          <span className="font-num min-w-[42px] text-right text-[11px] font-semibold text-[#141413]">
                            ₹{item.line_total}
                          </span>
                          <button
                            type="button"
                            disabled={busy}
                            aria-label={`Remove ${item.name}`}
                            onClick={() => void handleQty(group.restaurant_id, item.dish_id, 0)}
                            className="px-1 text-[11px] text-[#78716C] hover:text-[#B91C1C]"
                          >
                            ×
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>

                  {/* High-value warning & reconfirm checkbox: STRICTLY hidden unless THIS restaurant subtotal > ₹2,000 */}
                  {isHighValue && (
                    <div className="mt-2 space-y-2 rounded border border-[#B45309]/40 bg-[#FEF6EA] p-2.5 text-[11px] text-[#B45309]">
                      <p className="font-semibold">
                        High-value order (&gt; ₹2,000): explicit confirmation required.
                      </p>
                      <label className="flex cursor-pointer items-start gap-2">
                        <input
                          type="checkbox"
                          checked={isReconfirmed}
                          onChange={(e) =>
                            setReconfirmByRest((prev) => ({
                              ...prev,
                              [group.restaurant_id]: e.target.checked,
                            }))
                          }
                          className="mt-0.5 accent-[#B45309]"
                        />
                        <span>
                          I confirm placing this high-value order of ₹{group.subtotal} from{" "}
                          {group.restaurant_name}.
                        </span>
                      </label>
                    </div>
                  )}

                  {!preview ? (
                    <button
                      type="button"
                      disabled={busy || !group.is_open || (isHighValue && !isReconfirmed)}
                      onClick={() => void handlePreview(group)}
                      className="mt-2.5 w-full rounded-md bg-[#141413] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#D94E1F] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {busy
                        ? "Preparing preview..."
                        : `Preview & Checkout (₹${group.subtotal})`}
                    </button>
                  ) : (
                    <div className="mt-2.5 space-y-2 rounded-md border border-[#1E6F50]/35 bg-[#EDF6F2] p-2.5">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-medium text-[#1E6F50]">
                          Receipt · {preview.confirmation_id.slice(0, 12)}...
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => invalidateRestaurantPreview(group.restaurant_id)}
                          className="text-[11px] font-medium text-[#5C5A55] hover:text-[#141413]"
                        >
                          Edit
                        </button>
                      </div>
                      <p className="font-num text-[10px] text-[#5C5A55]">
                        Expires {new Date(preview.expires_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · ETA {preview.eta_mins}m
                      </p>
                      <button
                        type="button"
                        disabled={busy || (previewHighValue && !isReconfirmed)}
                        onClick={() => void handlePlace(group)}
                        className="w-full rounded-md bg-[#D94E1F] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C2441A] disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        {busy ? "Placing order..." : `Place Order (₹${preview.total_amount})`}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}

            {/* Combined Multi-Restaurant Footer */}
            <div className="flex items-center justify-between border-t border-[#E8E6E1] pt-3">
              <div>
                <p className="text-[11px] text-[#5C5A55]">
                  Combined total ({groups.length} restaurant{groups.length === 1 ? "" : "s"})
                </p>
                <p className="font-num text-sm font-bold text-[#141413]">
                  ₹{cart.grand_total_amount || cart.total_amount}
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmClearTarget("ALL")}
                className="rounded border border-[#B91C1C]/35 px-3 py-1.5 text-[11px] font-semibold text-[#B91C1C] transition-colors hover:bg-[#FCEEEE] disabled:opacity-50"
              >
                Clear Cart
              </button>
            </div>
          </div>
        )}
      </aside>

      <ConfirmDialog
        open={Boolean(confirmClearTarget)}
        title={
          confirmClearTarget === "ALL"
            ? "Clear entire cart?"
            : "Remove this restaurant from cart?"
        }
        message={
          confirmClearTarget === "ALL"
            ? `All ${cart.item_count} items across ${groups.length} restaurant(s) will be removed.`
            : confirmClearTarget
              ? `All ${confirmClearTarget.item_count} item(s) from ${confirmClearTarget.restaurant_name} will be removed.`
              : ""
        }
        confirmLabel="Remove items"
        cancelLabel="Keep items"
        tone="danger"
        busy={busy}
        onConfirm={() => void handleClearConfirmed()}
        onCancel={() => setConfirmClearTarget(null)}
      />
    </>
  );
}
