import { AnimatePresence, motion } from "motion/react";
import { useEffect } from "react";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "danger" | "warning" | "default";
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  tone = "danger",
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, busy, onCancel]);

  const confirmClass =
    tone === "danger"
      ? "bg-[#B91C1C] hover:bg-[#991B1B] text-white"
      : tone === "warning"
        ? "bg-[#D94E1F] hover:bg-[#C2441A] text-white"
        : "bg-[#141413] hover:bg-[#D94E1F] text-white";

  const accentClass =
    tone === "danger"
      ? "border-[#B91C1C]/30 bg-[#FCEEEE] text-[#B91C1C]"
      : tone === "warning"
        ? "border-[#B45309]/30 bg-[#FEF6EA] text-[#B45309]"
        : "border-[#E8E6E1] bg-[#F3F2EE] text-[#141413]";

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-dialog-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            onClick={() => {
              if (!busy) onCancel();
            }}
            className="absolute inset-0 bg-[#141413]/40 backdrop-blur-[1px]"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.16, ease: "easeOut" }}
            className="relative z-10 w-full max-w-sm rounded-xl border border-[#E8E6E1] bg-white p-5 shadow-xl"
          >
            <div className="flex items-start gap-3">
              <span
                className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-sm font-bold ${accentClass}`}
                aria-hidden="true"
              >
                {tone === "default" ? "?" : "!"}
              </span>
              <div className="min-w-0">
                <h3
                  id="confirm-dialog-title"
                  className="font-editorial text-base font-bold text-[#141413]"
                >
                  {title}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#5C5A55]">{message}</p>
              </div>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={onCancel}
                className="rounded-md border border-[#E8E6E1] bg-white px-3.5 py-1.5 text-xs font-medium text-[#141413] transition-colors hover:bg-[#F3F2EE] disabled:opacity-50"
              >
                {cancelLabel}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={onConfirm}
                className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${confirmClass}`}
              >
                {busy ? "Please wait..." : confirmLabel}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
