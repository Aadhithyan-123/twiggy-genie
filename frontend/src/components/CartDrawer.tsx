import { useState } from "react";
import { api } from "../lib/api";
import type { Cart, OrderPreview } from "../types";

interface CartDrawerProps {
  cart: Cart;
  onCartUpdated: () => void;
  onOrderPlaced: (orderId: string) => void;
  onError: (msg: string) => void;
}

export function CartDrawer({ cart, onCartUpdated, onOrderPlaced, onError }: CartDrawerProps) {
  const [preview, setPreview] = useState<OrderPreview | null>(null);
  const [highValueChecked, setHighValueChecked] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleQty = async (dishId: string, qty: number) => {
    setBusy(true);
    try {
      await api.updateCartQty(dishId, qty);
      setPreview(null);
      setHighValueChecked(false);
      onCartUpdated();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not update cart");
    } finally {
      setBusy(false);
    }
  };

  const handlePreview = async () => {
    setBusy(true);
    try {
      const res = await api.previewOrder(false);
      setPreview(res);
      setHighValueChecked(false);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Preview rejected");
    } finally {
      setBusy(false);
    }
  };

  const handlePlace = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      const { order } = await api.placeOrder(
        preview.confirmation_id,
        preview.requires_reconfirm ? highValueChecked : false,
      );
      setPreview(null);
      setHighValueChecked(false);
      onCartUpdated();
      onOrderPlaced(order.id);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Order placement failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside className="rounded-lg border border-[#E8E6E1] bg-white p-4">
      <div className="flex items-center justify-between border-b border-[#E8E6E1] pb-3">
        <h2 className="text-sm font-semibold text-[#141413]">Your Cart</h2>
        {cart.eta_mins !== null && (
          <span className="font-num text-xs font-medium text-[#D94E1F]">ETA {cart.eta_mins}m</span>
        )}
      </div>

      {cart.items.length === 0 ? (
        <p className="py-8 text-center text-xs text-[#78716C]">
          No items yet. Select dishes from the catalog or ask Genie.
        </p>
      ) : (
        <div className="mt-3 space-y-3">
          <p className="text-xs font-medium text-[#57534E]">{cart.restaurant_name}</p>

          <ul className="divide-y divide-[#E8E6E1]">
            {cart.items.map((item) => (
              <li key={item.dish_id} className="flex items-center justify-between gap-2 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-[#141413]">{item.name}</p>
                  <p className="font-num text-[11px] text-[#78716C]">₹{item.price} each</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleQty(item.dish_id, item.quantity - 1)}
                    className="h-6 w-6 rounded border border-[#E8E6E1] text-xs"
                  >
                    -
                  </button>
                  <span className="font-num w-4 text-center text-xs">{item.quantity}</span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleQty(item.dish_id, item.quantity + 1)}
                    className="h-6 w-6 rounded border border-[#E8E6E1] text-xs"
                  >
                    +
                  </button>
                </div>
              </li>
            ))}
          </ul>

          <div className="flex items-center justify-between border-t border-[#E8E6E1] pt-3 text-sm font-semibold">
            <span>Total</span>
            <span className="font-num">₹{cart.total_amount}</span>
          </div>

          {cart.requires_reconfirm && (
            <div className="rounded border border-[#B45309]/40 bg-[#B45309]/10 p-2.5 text-xs text-[#B45309]">
              Order exceeds ₹2,000. Explicit second confirmation is required before placement.
            </div>
          )}

          {!preview ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handlePreview()}
              className="w-full rounded bg-[#141413] px-4 py-2 text-xs font-medium text-white hover:bg-[#D94E1F] disabled:opacity-50"
            >
              Preview Order
            </button>
          ) : (
            <div className="space-y-2.5 rounded border border-[#1E6F50]/30 bg-[#1E6F50]/[0.04] p-3">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[#57534E]">Confirmation</span>
                <span className="font-num font-medium text-[#1E6F50]">
                  {preview.confirmation_id}
                </span>
              </div>

              {preview.requires_reconfirm && (
                <label className="flex items-start gap-2 text-xs text-[#B45309]">
                  <input
                    type="checkbox"
                    checked={highValueChecked}
                    onChange={(e) => setHighValueChecked(e.target.checked)}
                    className="mt-0.5 accent-[#B45309]"
                  />
                  I confirm placing this high-value order of ₹{preview.total_amount}.
                </label>
              )}

              <button
                type="button"
                disabled={busy || (preview.requires_reconfirm && !highValueChecked)}
                onClick={() => void handlePlace()}
                className="w-full rounded bg-[#D94E1F] px-4 py-2 text-xs font-medium text-white hover:bg-[#C2441A] disabled:opacity-50"
              >
                Place Order (₹{preview.total_amount})
              </button>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
