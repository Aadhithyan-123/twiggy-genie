import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState, type Dispatch, type FormEvent, type SetStateAction } from "react";
import { api } from "../lib/api";
import type { AgentToolTrace, ChatMessage, ContextSuggestion, UserProfile } from "../types";

interface GenieChatProps {
  user: UserProfile;
  context: ContextSuggestion | null;
  messages: ChatMessage[];
  setMessages: Dispatch<SetStateAction<ChatMessage[]>>;
  pendingPrompt?: string | null;
  onPendingPromptConsumed?: () => void;
  onCartUpdated: () => void;
  onOrdersRefresh: () => void;
  onOrderPlaced: (orderId?: string) => void;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous?: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
}

type VoiceStage = "idle" | "listening" | "review";

function TraceLedgerRow({ trace }: { trace: AgentToolTrace }) {
  const [expanded, setExpanded] = useState(false);
  const label = trace.name ?? trace.tool;
  const isAmber = trace.errorCode === "HIGH_VALUE_RECONFIRM_REQUIRED";
  const statusColor = trace.ok
    ? "text-[#1E6F50]"
    : isAmber
      ? "text-[#B45309]"
      : "text-[#B91C1C]";
  const dotColor = trace.ok ? "bg-[#1E6F50]" : isAmber ? "bg-[#B45309]" : "bg-[#B91C1C]";

  const entries = Object.entries(trace.args).filter(([, v]) => v !== undefined && v !== null);

  return (
    <div className="overflow-hidden rounded border border-[#E8E6E1] bg-white">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between gap-3 px-2.5 py-1.5 text-left text-[11px] hover:bg-[#F3F2EE]"
      >
        <div className="flex min-w-0 items-center gap-2">
          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotColor}`} />
          <span className={`font-medium ${statusColor}`}>{label}</span>
          <span className="truncate text-[#5C5A55]">{trace.summary}</span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="font-num text-[#5C5A55]">{trace.latencyMs}ms</span>
          <span className="text-[#5C5A55]">{expanded ? "▾" : "▸"}</span>
        </div>
      </button>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="border-t border-[#E8E6E1] bg-[#FAFAF8] px-3 py-2 text-[11px]"
          >
            {entries.length === 0 ? (
              <p className="text-[#5C5A55]">No arguments</p>
            ) : (
              <dl className="grid grid-cols-[120px_1fr] gap-x-3 gap-y-1">
                {entries.map(([key, val]) => (
                  <div key={key} className="contents">
                    <dt className="truncate text-[#5C5A55]">{key}</dt>
                    <dd className="truncate text-[#141413]">{String(val)}</dd>
                  </div>
                ))}
              </dl>
            )}
            <p className={`mt-1.5 border-t border-[#E8E6E1] pt-1.5 font-medium ${statusColor}`}>
              Outcome: {trace.ok ? "OK" : trace.errorCode ?? "BLOCKED"} — {trace.summary}
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function GenieChat({
  user,
  context,
  messages,
  setMessages,
  pendingPrompt,
  onPendingPromptConsumed,
  onCartUpdated,
  onOrdersRefresh,
  onOrderPlaced,
}: GenieChatProps) {
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [liveText, setLiveText] = useState("");
  const [liveTraces, setLiveTraces] = useState<AgentToolTrace[]>([]);
  const [voiceStage, setVoiceStage] = useState<VoiceStage>("idle");
  const [speakReplies, setSpeakReplies] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const baseInputRef = useRef<string>("");
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const [orderPlacedCard, setOrderPlacedCard] = useState<{ summary: string; orderId?: string } | null>(null);
  const seenSseKeysRef = useRef<Set<string>>(new Set());
  const activeStreamsRef = useRef<Map<string, () => void>>(new Map());

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, liveText, liveTraces.length, streaming]);

  useEffect(() => {
    if (!pendingPrompt || streaming) return;
    const text = pendingPrompt;
    onPendingPromptConsumed?.();
    void sendMessage(text);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingPrompt, streaming]);

  useEffect(() => {
    return () => {
      for (const stop of activeStreamsRef.current.values()) stop();
      activeStreamsRef.current.clear();
    };
  }, []);

  const subscribeOrderUpdates = (orderId: string) => {
    if (activeStreamsRef.current.has(orderId)) return;
    const stop = api.streamOrder(orderId, (event, data) => {
      if (event === "status" && data.status) {
        const key = `${orderId}:${data.status}`;
        if (seenSseKeysRef.current.has(key)) return;
        seenSseKeysRef.current.add(key);
        const shortId = orderId.slice(0, 8);
        const eta = typeof data.eta_mins === "number" ? data.eta_mins : 0;
        const msg = `Live Order Update (${shortId}): **${data.status.replaceAll("_", " ")}** · ETA ${eta}m`;
        setMessages((prev) => [...prev, { role: "assistant", content: msg }]);
        onOrdersRefresh();
      }
      if (event === "done") {
        activeStreamsRef.current.delete(orderId);
        stop();
      }
    });
    activeStreamsRef.current.set(orderId, stop);
  };

  const speak = (text: string) => {
    if (!speakReplies || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en-IN";
    window.speechSynthesis.speak(utterance);
  };

  // 3-tap voice mic:
  // Tap 1 (idle) -> start listening (continuous mode, fills input box)
  // Tap 2 (listening) -> stop listening, keep text in input box for review
  // Tap 3 (review) -> clear unsent voice text and return to idle
  const handleVoiceMicClick = () => {
    if (typeof window === "undefined") return;

    if (voiceStage === "listening") {
      const rec = recognitionRef.current;
      if (rec) {
        rec.onresult = null;
        rec.onend = null;
        rec.onerror = null;
        rec.stop();
        recognitionRef.current = null;
      }
      setVoiceStage(input.trim().length > 0 ? "review" : "idle");
      return;
    }

    if (voiceStage === "review") {
      setInput("");
      baseInputRef.current = "";
      setVoiceStage("idle");
      setVoiceNote(null);
      return;
    }

    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) {
      setVoiceNote("Voice input requires Chrome, Edge, or Safari with Web Speech API.");
      return;
    }
    setVoiceNote(null);

    const rec = new Ctor();
    rec.lang = "en-IN";
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    baseInputRef.current = input.trim();
    rec.onresult = (ev) => {
      const parts: string[] = [];
      for (let i = 0; i < ev.results.length; i += 1) {
        const piece = ev.results[i]?.[0]?.transcript?.trim();
        if (piece) parts.push(piece);
      }
      const combined = parts.join(" ").trim();
      if (combined) {
        setInput(baseInputRef.current ? `${baseInputRef.current} ${combined}` : combined);
      }
    };
    rec.onend = () => {
      setVoiceStage((curr) => (curr === "listening" ? "review" : curr));
    };
    rec.onerror = () => {
      setVoiceStage("idle");
    };
    recognitionRef.current = rec;
    setVoiceStage("listening");
    rec.start();
  };

  const sendMessage = async (textToSend: string) => {
    const clean = textToSend.trim();
    if (!clean || streaming) return;

    if (voiceStage === "listening") {
      const rec = recognitionRef.current;
      if (rec) {
        rec.onresult = null;
        rec.onend = null;
        rec.onerror = null;
        rec.stop();
        recognitionRef.current = null;
      }
    }
    setVoiceStage("idle");
    baseInputRef.current = "";

    const historyPayload = messages
      .filter((m) => !m.content.startsWith("Error:"))
      .map((m) => ({ role: m.role, content: m.content }));
    setMessages((prev) => [...prev, { role: "user", content: clean }]);
    setInput("");
    setStreaming(true);
    setLiveText("");
    setLiveTraces([]);

    const collectedTraces: AgentToolTrace[] = [];

    await api.streamAgentChat(clean, historyPayload, {
      onTrace: (trace) => {
        collectedTraces.push(trace);
        setLiveTraces([...collectedTraces]);
        const name = trace.name ?? trace.tool;
        if (name === "add_to_cart" || name === "preview_order" || name === "view_cart") {
          onCartUpdated();
        }
        if (name === "place_order" && trace.ok) {
          onCartUpdated();
          onOrdersRefresh();
          setOrderPlacedCard({
            summary: trace.summary || "Your order has been placed.",
          });
          // Fetch latest order to subscribe for deduplicated SSE updates
          void api
            .orders()
            .then((res) => {
              const latest = res.orders[0];
              if (latest) {
                setOrderPlacedCard({
                  summary: `Order ${latest.id.slice(0, 8)} at ${latest.restaurant_name ?? latest.restaurant_id} (₹${latest.total_amount})`,
                  orderId: latest.id,
                });
                subscribeOrderUpdates(latest.id);
              }
            })
            .catch(() => {});
        }
        if (name === "cancel_order" && trace.ok) {
          onOrdersRefresh();
        }
      },
      onText: (chunk) => {
        setLiveText((prev) => prev + chunk);
      },
      onDone: ({ reply, traces }) => {
        const finalText = reply || "Done.";
        setMessages((prev) => [...prev, { role: "assistant", content: finalText, traces }]);
        setLiveText("");
        setLiveTraces([]);
        setStreaming(false);
        speak(finalText);
      },
      onError: (msg) => {
        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: `Error: ${msg}`, traces: collectedTraces },
        ]);
        setLiveText("");
        setLiveTraces([]);
        setStreaming(false);
      },
    });
  };

  const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant");
  const showQuickConfirm =
    !streaming &&
    Boolean(lastAssistant?.traces?.some((t) => (t.name ?? t.tool) === "preview_order" && t.ok));

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  const voiceButtonLabel =
    voiceStage === "listening" ? "Stop" : voiceStage === "review" ? "Clear" : "Voice";
  const voiceButtonStyle =
    voiceStage === "listening"
      ? "border-[#D94E1F] bg-[#D94E1F] text-white"
      : voiceStage === "review"
        ? "border-[#B91C1C] bg-[#FCEEEE] text-[#B91C1C] hover:bg-[#B91C1C] hover:text-white"
        : "border-[#E8E6E1] bg-white text-[#141413] hover:border-[#141413]/40";

  return (
    <div className="flex h-[calc(100vh-215px)] min-h-[380px] flex-col rounded-lg border border-[#E8E6E1] bg-white">
      <div className="border-b border-[#E8E6E1]">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <h2 className="font-editorial text-lg font-semibold text-[#141413]">Genie</h2>
          <label className="flex items-center gap-1.5 text-xs text-[#5C5A55]">
            <input
              type="checkbox"
              checked={speakReplies}
              onChange={(e) => setSpeakReplies(e.target.checked)}
              className="accent-[#D94E1F]"
            />
            Voice output
          </label>
        </div>

        {context && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-[#E8E6E1]/70 bg-[#FAFAF8] px-4 py-2">
            <span className="text-[11px] font-medium text-[#5C5A55]">
              {context.meal_window} · {context.weather}
              {context.temp_c !== null ? ` ${context.temp_c}°C` : ""}:
            </span>
            {context.suggestions.slice(0, 2).map((s) => (
              <button
                key={`bar-${s}`}
                type="button"
                disabled={streaming}
                onClick={() => void sendMessage(s)}
                className="rounded border border-[#E8E6E1] bg-white px-2 py-0.5 text-[11px] font-medium text-[#141413] hover:border-[#D94E1F] hover:text-[#D94E1F] disabled:opacity-50"
              >
                {s}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
        {messages.length === 0 && context && (
          <div className="space-y-3 rounded-md border border-[#E8E6E1] bg-[#FAFAF8] p-4">
            <p className="text-[11px] font-medium uppercase tracking-wider text-[#5C5A55]">
              {context.meal_window} · {context.city}
            </p>
            <div className="flex flex-wrap gap-2">
              {context.memory.usualSuggestion && (
                <button
                  type="button"
                  onClick={() => void sendMessage(context.memory.usualSuggestion!)}
                  className="rounded border border-[#1E6F50]/30 bg-[#EDF6F2] px-3 py-1.5 text-xs font-medium text-[#1E6F50]"
                >
                  {context.memory.usualSuggestion}
                </button>
              )}
              {context.suggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => void sendMessage(s)}
                  className="rounded border border-[#E8E6E1] bg-white px-3 py-1.5 text-xs font-medium text-[#141413] hover:border-[#D94E1F] hover:text-[#D94E1F]"
                >
                  {s}
                </button>
              ))}
              <button
                type="button"
                onClick={() => void sendMessage("kuch tasty veg khila do under 400")}
                className="rounded border border-[#E8E6E1] bg-white px-3 py-1.5 text-xs font-medium text-[#141413] hover:border-[#D94E1F] hover:text-[#D94E1F]"
              >
                &ldquo;kuch tasty veg khila do under 400&rdquo;
              </button>
            </div>
          </div>
        )}

        {messages.map((m, idx) => (
          <motion.div
            key={idx}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="max-w-[68ch] space-y-2 border-b border-[#E8E6E1]/70 pb-4 last:border-b-0"
          >
            <p className="text-[11px] font-medium uppercase tracking-wider text-[#5C5A55]">
              {m.role === "user" ? "You" : "Genie"}
            </p>
            <div className="whitespace-pre-wrap text-sm leading-relaxed text-[#141413]">
              {m.content}
            </div>

            {m.traces && m.traces.length > 0 && (
              <div className="space-y-1 pt-1">
                {m.traces.map((t, tIdx) => (
                  <TraceLedgerRow key={tIdx} trace={t} />
                ))}
              </div>
            )}
          </motion.div>
        ))}

        {streaming && (
          <div className="max-w-[68ch] space-y-2 rounded-md border border-[#E8E6E1] bg-[#FAFAF8] p-3">
            <p className="text-[11px] font-medium uppercase tracking-wider text-[#5C5A55]">
              Genie
            </p>
            {liveText && (
              <div className="whitespace-pre-wrap text-sm leading-relaxed text-[#141413]">
                {liveText}
              </div>
            )}
            <div className="space-y-1">
              {liveTraces.map((t, idx) => (
                <TraceLedgerRow key={idx} trace={t} />
              ))}
            </div>
          </div>
        )}

        {orderPlacedCard && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#1E6F50]/35 bg-[#EDF6F2] p-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#1E6F50]">
                Order Placed
              </p>
              <p className="mt-0.5 text-xs font-medium text-[#141413]">
                {orderPlacedCard.summary}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                const targetId = orderPlacedCard.orderId;
                setOrderPlacedCard(null);
                onOrderPlaced(targetId);
              }}
              className="rounded-md bg-[#1E6F50] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#17573E]"
            >
              Show Order
            </button>
          </div>
        )}

        <div ref={bottomRef} />
        {showQuickConfirm && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void sendMessage("Yes, please place the order.")}
              className="rounded-md bg-[#D94E1F] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#BF4319]"
            >
              Yes, place order
            </button>
            <button
              type="button"
              onClick={() =>
                void sendMessage("Yes, I explicitly confirm the high-value order above ₹2,000.")
              }
              className="rounded-md border border-[#B45309]/40 bg-[#FEF6EA] px-3 py-1.5 text-xs font-medium text-[#B45309]"
            >
              Confirm &gt; ₹2,000
            </button>
            <button
              type="button"
              onClick={() => void sendMessage("View my cart first.")}
              className="rounded-md border border-[#E8E6E1] bg-white px-3 py-1.5 text-xs font-medium text-[#141413]"
            >
              View cart
            </button>
          </div>
        )}
      </div>

      {/* Scope Boundary Chips above composer */}
      <div className="border-t border-[#E8E6E1] bg-[#FAFAF8] px-3 pt-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="rounded border border-[#1E6F50]/25 bg-[#EDF6F2] px-2 py-0.5 text-[11px] font-medium text-[#1E6F50]">
            {user.diet === "jain"
              ? "Jain"
              : user.diet === "veg"
                ? "Veg"
                : user.diet === "eggetarian"
                  ? "Eggetarian"
                  : "Non-Veg"}
          </span>
          {user.allergens.map((a) => (
            <span
              key={a}
              className="rounded border border-[#B91C1C]/25 bg-[#FCEEEE] px-2 py-0.5 text-[11px] font-medium text-[#B91C1C]"
            >
              No: {a.replace("_", " ")}
            </span>
          ))}
          {user.budget && (
            <span className="font-num rounded border border-[#E8E6E1] bg-white px-2 py-0.5 text-[11px] font-medium text-[#141413]">
              ≤ ₹{user.budget}
            </span>
          )}
          <span className="rounded border border-[#B45309]/30 bg-[#FEF6EA] px-2 py-0.5 text-[11px] font-medium text-[#B45309]">
            Confirm &gt; <span className="font-num">₹2,000</span>
          </span>
        </div>

        {voiceNote && <p className="pt-1.5 text-[11px] text-[#B45309]">{voiceNote}</p>}
        <form onSubmit={handleSubmit} className="flex items-center gap-2 py-2.5">
          <button
            type="button"
            onClick={handleVoiceMicClick}
            aria-label={voiceButtonLabel}
            title={
              voiceStage === "listening"
                ? "Tap to stop listening"
                : voiceStage === "review"
                  ? "Tap again to clear voice text"
                  : "Tap to start continuous voice input"
            }
            className={`inline-flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-md border transition-colors ${voiceButtonStyle}`}
          >
            {voiceStage === "listening" ? (
              <svg className="h-4 w-4 animate-pulse" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <rect x="6" y="6" width="12" height="12" rx="2" />
              </svg>
            ) : voiceStage === "review" ? (
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M18 6 6 18" />
                <path d="m6 6 12 12" />
              </svg>
            ) : (
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
                <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                <line x1="12" x2="12" y1="19" y2="22" />
              </svg>
            )}
          </button>

          <input
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              if (voiceStage === "review" && e.target.value.trim().length === 0) {
                setVoiceStage("idle");
              }
            }}
            placeholder={
              voiceStage === "listening"
                ? "Listening... tap Stop when done"
                : voiceStage === "review"
                  ? "Review text, Send, or tap Clear"
                  : "Order in English or Hinglish..."
            }
            className="flex-1 rounded-md border border-[#E8E6E1] bg-white px-3 py-2 text-sm text-[#141413] focus:border-[#D5D2CA] focus:outline-none"
          />

          <button
            type="submit"
            disabled={streaming || !input.trim()}
            className="rounded-md bg-[#D94E1F] px-4 py-2 text-sm font-medium text-white hover:bg-[#BF4319] disabled:opacity-50"
          >
            Send
          </button>
        </form>
      </div>
    </div>
  );
}
