import { useEffect, useState } from "react";
import { api } from "../lib/api";
import type { OrderRecord } from "../types";
import { ConfirmDialog } from "./ConfirmDialog";

const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];

interface OrderTrackerProps {
  orders: OrderRecord[];
  selectedOrderId?: string | null;
  onSelectOrder: (orderId: string | null) => void;
  onRefresh: () => void;
  onReorder: (order: OrderRecord) => void;
  onError: (msg: string) => void;
  onSuccess: (msg: string) => void;
}

export function OrderTracker({
  orders,
  selectedOrderId,
  onSelectOrder,
  onRefresh,
  onReorder,
  onError,
  onSuccess,
}: OrderTrackerProps) {
  const [liveStatus, setLiveStatus] = useState<
    Record<string, { status: string; eta_mins?: number }>
  >({});
  const [pendingCancel, setPendingCancel] = useState<OrderRecord | null>(null);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    const cleanups: Array<() => void> = [];
    for (const o of orders) {
      if (o.status === "DELIVERED" || o.status === "CANCELLED") continue;
      const stop = api.streamOrder(o.id, (event, data) => {
        if (event === "status" && data.status) {
          setLiveStatus((prev) => ({
            ...prev,
            [o.id]: { status: data.status!, eta_mins: data.eta_mins },
          }));
        }
        if (event === "done") {
          onRefresh();
        }
      });
      cleanups.push(stop);
    }
    return () => cleanups.forEach((fn) => fn());
  }, [orders, onRefresh]);

  const handleConfirmCancel = async () => {
    if (!pendingCancel) return;
    setCancelling(true);
    const target = pendingCancel;
    try {
      await api.cancelOrder(target.id);
      setLiveStatus((prev) => ({
        ...prev,
        [target.id]: { status: "CANCELLED", eta_mins: 0 },
      }));
      onSuccess(`Order ${target.confirmation_id} cancelled`);
      setPendingCancel(null);
      onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not cancel order");
    } finally {
      setCancelling(false);
    }
  };

  const isToday = (iso?: string) => {
    if (!iso) return false;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return false;
    const now = new Date();
    return (
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate()
    );
  };

  const currentOrders = orders.filter((o) => {
    const s = liveStatus[o.id]?.status ?? o.status;
    return s !== "DELIVERED" && s !== "CANCELLED";
  });
  const recentlyDeliveredOrders = orders.filter((o) => {
    const s = liveStatus[o.id]?.status ?? o.status;
    return s === "DELIVERED" && isToday(o.updated_at || o.created_at);
  });
  const previousOrders = orders.filter((o) => {
    const s = liveStatus[o.id]?.status ?? o.status;
    return s === "CANCELLED" || (s === "DELIVERED" && !isToday(o.updated_at || o.created_at));
  });

  if (orders.length === 0) {
    return (
      <div className="rounded-lg border border-[#E8E6E1] bg-white p-10 text-center">
        <p className="text-sm font-medium text-[#141413]">No orders yet</p>
        <p className="mt-1 text-xs text-[#57534E]">
          Preview and place an order to see live SSE tracking here.
        </p>
      </div>
    );
  }

  const renderOrderCard = (order: OrderRecord) => {
    const status = liveStatus[order.id]?.status ?? order.status;
    const eta = liveStatus[order.id]?.eta_mins ?? order.eta_mins;
    const stepIdx = STEPS.indexOf(status);
    // Strict rule: cancel allowed only while PLACED or ACCEPTED
    const canCancel = status === "PLACED" || status === "ACCEPTED";
    const isExpanded = selectedOrderId === order.id;

    return (
      <div
        key={order.id}
        className={`rounded-lg border bg-white transition-all ${
          isExpanded ? "border-[#D94E1F] ring-1 ring-[#D94E1F]/20" : "border-[#E8E6E1]"
        }`}
      >
        <button
          type="button"
          onClick={() => onSelectOrder(isExpanded ? null : order.id)}
          className="flex w-full flex-wrap items-center justify-between gap-3 p-4 text-left hover:bg-[#FAFAF8]"
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="truncate text-sm font-semibold text-[#141413]">
                {order.restaurant_name ?? order.restaurant_id}
              </h3>
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                  status === "CANCELLED"
                    ? "bg-[#FCEEEE] text-[#B91C1C]"
                    : status === "DELIVERED"
                      ? "bg-[#EDF6F2] text-[#1E6F50]"
                      : "bg-[#FFF5F1] text-[#D94E1F]"
                }`}
              >
                {status.replaceAll("_", " ")}
              </span>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
              <p className="font-num text-[11px] text-[#78716C]">
                {order.confirmation_id} · {order.items_snapshot.length} dish
                {order.items_snapshot.length === 1 ? "" : "es"}
              </p>
              {(order.group_share_code || order.confirmation_id?.startsWith("grp_")) && (() => {
                const code = order.group_share_code ?? order.confirmation_id.split("_")[1]?.toUpperCase() ?? "";
                if (!code) return null;
                const modeLabel = order.group_mode ?? "Group";
                const members = order.group_members ?? [];
                return (
                  <span className="inline-flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded border border-[#0F766E]/30 bg-[#F0FDFA] px-1.5 py-0.5 text-[10px] font-semibold text-[#0F766E]">
                      GROUP ORDER ID: {code}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void navigator.clipboard?.writeText(code);
                          onSuccess(`Copied group code ${code}`);
                        }}
                        className="underline hover:text-[#0F172A]"
                      >
                        Copy
                      </button>
                    </span>
                    <span className="rounded bg-[#0F172A]/8 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F172A]">
                      {modeLabel} Order
                    </span>
                    {members.length > 0 && (
                      <span className="text-[10px] font-medium text-[#475569]">
                        People: {members.join(", ")}
                      </span>
                    )}
                  </span>
                );
              })()}
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="font-num text-sm font-semibold text-[#141413]">
              ₹{order.total_amount}
            </span>
            {status !== "DELIVERED" && status !== "CANCELLED" && (
              <span className="font-num rounded bg-[#D94E1F]/10 px-2 py-0.5 text-xs font-medium text-[#D94E1F]">
                {eta}m
              </span>
            )}
            <span className="text-xs text-[#5C5A55]">{isExpanded ? "▾" : "▸"}</span>
          </div>
        </button>

        {isExpanded && (
          <div className="space-y-4 border-t border-[#E8E6E1] px-4 pb-4 pt-3">
            {/* Dishes ordered breakdown */}
            <div className="rounded-md border border-[#E8E6E1] bg-[#FAFAF8] p-3">
              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#5C5A55]">
                Dishes Ordered
              </p>
              <ul className="space-y-1">
                {order.items_snapshot.map((item, idx) => (
                  <li key={`${item.dish_id}-${idx}`} className="flex justify-between text-xs">
                    <span className="text-[#141413]">
                      {item.quantity} × {item.name}
                    </span>
                    <span className="font-num text-[#5C5A55]">
                      ₹{item.line_total ?? item.price * item.quantity}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            {/* 5-stage live tracking bar */}
            {status === "CANCELLED" ? (
              <p className="rounded border border-[#B91C1C]/30 bg-[#B91C1C]/5 px-3 py-2 text-xs font-medium text-[#B91C1C]">
                Order cancelled
              </p>
            ) : (
              <div className="grid grid-cols-5 gap-2">
                {STEPS.map((s, idx) => {
                  const done = stepIdx >= idx;
                  return (
                    <div key={s} className="space-y-1.5">
                      <div
                        className={`h-1.5 rounded-full transition-colors duration-300 ${
                          done ? "bg-[#1E6F50]" : "bg-[#E8E6E1]"
                        }`}
                      />
                      <p
                        className={`text-[10px] font-medium ${
                          done ? "text-[#141413]" : "text-[#A8A29E]"
                        }`}
                      >
                        {s.replaceAll("_", " ")}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Actions */}
            <div className="flex flex-wrap items-center justify-end gap-2">
              {canCancel && (
                <button
                  type="button"
                  onClick={() => setPendingCancel(order)}
                  className="rounded border border-[#B91C1C]/35 px-3 py-1.5 text-xs font-semibold text-[#B91C1C] transition-colors hover:bg-[#FCEEEE]"
                >
                  Cancel Order
                </button>
              )}
              {status === "DELIVERED" && (
                <button
                  type="button"
                  onClick={() => onReorder(order)}
                  className="rounded bg-[#141413] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#D94E1F]"
                >
                  Reorder
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      <div className="space-y-6">
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#5C5A55]">
              Current Orders ({currentOrders.length})
            </h2>
          </div>
          {currentOrders.length === 0 ? (
            <p className="rounded-lg border border-dashed border-[#E8E6E1] bg-white px-4 py-5 text-center text-xs text-[#5C5A55]">
              No active orders right now.
            </p>
          ) : (
            <div className="space-y-2.5">{currentOrders.map(renderOrderCard)}</div>
          )}
        </section>

        <section className="space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#1E6F50]">
            Recently Delivered Orders ({recentlyDeliveredOrders.length})
          </h2>
          {recentlyDeliveredOrders.length === 0 ? (
            <p className="rounded-lg border border-dashed border-[#E8E6E1] bg-white px-4 py-5 text-center text-xs text-[#5C5A55]">
              Orders delivered today will appear here.
            </p>
          ) : (
            <div className="space-y-2.5">{recentlyDeliveredOrders.map(renderOrderCard)}</div>
          )}
        </section>

        <section className="space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#5C5A55]">
            Previous Orders ({previousOrders.length})
          </h2>
          {previousOrders.length === 0 ? (
            <p className="rounded-lg border border-dashed border-[#E8E6E1] bg-white px-4 py-5 text-center text-xs text-[#5C5A55]">
              Yesterday&apos;s and earlier orders will appear here.
            </p>
          ) : (
            <div className="space-y-2.5">{previousOrders.map(renderOrderCard)}</div>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={Boolean(pendingCancel)}
        title="Cancel this order?"
        message={
          pendingCancel
            ? `Order ${pendingCancel.confirmation_id} from ${pendingCancel.restaurant_name ?? pendingCancel.restaurant_id} (₹${pendingCancel.total_amount}) will be cancelled. This cannot be undone.`
            : ""
        }
        confirmLabel="Yes, cancel order"
        cancelLabel="Keep order"
        tone="danger"
        busy={cancelling}
        onConfirm={() => void handleConfirmCancel()}
        onCancel={() => setPendingCancel(null)}
      />
    </>
  );
}
