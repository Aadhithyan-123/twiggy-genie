import { useEffect, useState } from "react";
import { api } from "../lib/api";
import type { OrderRecord } from "../types";

const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];

interface OrderTrackerProps {
  orders: OrderRecord[];
  onRefresh: () => void;
  onError: (msg: string) => void;
}

export function OrderTracker({ orders, onRefresh, onError }: OrderTrackerProps) {
  const [liveStatus, setLiveStatus] = useState<Record<string, { status: string; eta_mins?: number }>>({});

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

  const handleCancel = async (orderId: string) => {
    try {
      await api.cancelOrder(orderId);
      onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not cancel order");
    }
  };

  if (orders.length === 0) {
    return (
      <div className="rounded-lg border border-[#E8E6E1] bg-white p-10 text-center text-sm text-[#57534E]">
        No orders yet. Preview and place an order to see live SSE tracking.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {orders.map((order) => {
        const status = liveStatus[order.id]?.status ?? order.status;
        const eta = liveStatus[order.id]?.eta_mins ?? order.eta_mins;
        const stepIdx = STEPS.indexOf(status);
        const canCancel = status === "PLACED" || status === "ACCEPTED" || status === "PREPARING";

        return (
          <div key={order.id} className="rounded-lg border border-[#E8E6E1] bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-[#141413]">
                  {order.restaurant_name ?? order.restaurant_id}
                </h3>
                <p className="font-num mt-0.5 text-[11px] text-[#78716C]">
                  {order.confirmation_id}
                </p>
              </div>

              <div className="flex items-center gap-3">
                <span className="font-num text-sm font-semibold text-[#141413]">
                  ₹{order.total_amount}
                </span>
                <span className="font-num rounded bg-[#D94E1F]/10 px-2 py-0.5 text-xs font-medium text-[#D94E1F]">
                  {status === "DELIVERED" ? "0m" : `${eta}m`}
                </span>
                {canCancel && (
                  <button
                    type="button"
                    onClick={() => void handleCancel(order.id)}
                    className="rounded border border-[#B91C1C]/30 px-2.5 py-1 text-xs font-medium text-[#B91C1C] hover:bg-[#B91C1C]/10"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>

            {status === "CANCELLED" ? (
              <p className="mt-4 rounded border border-[#B91C1C]/30 bg-[#B91C1C]/5 px-3 py-2 text-xs font-medium text-[#B91C1C]">
                Order cancelled
              </p>
            ) : (
              <div className="mt-5 grid grid-cols-5 gap-2">
                {STEPS.map((s, idx) => {
                  const done = stepIdx >= idx;
                  return (
                    <div key={s} className="space-y-1.5">
                      <div
                        className={`h-1.5 rounded-full ${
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
          </div>
        );
      })}
    </div>
  );
}
