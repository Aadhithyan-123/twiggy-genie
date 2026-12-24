import { useRef, useState, type FormEvent } from "react";
import { api } from "../lib/api";
import type { AgentToolTrace, ChatMessage, ContextSuggestion } from "../types";

interface GenieChatProps {
  context: ContextSuggestion | null;
  onCartUpdated: () => void;
  onOrderPlaced: () => void;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
}

export function GenieChat({ context, onCartUpdated, onOrderPlaced }: GenieChatProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [liveTraces, setLiveTraces] = useState<AgentToolTrace[]>([]);
  const [listening, setListening] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const speak = (text: string) => {
    if (!speakReplies || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en-IN";
    window.speechSynthesis.speak(utterance);
  };

  const toggleVoiceInput = () => {
    if (typeof window === "undefined") return;
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) return;

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const rec = new Ctor();
    rec.lang = "en-IN";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (ev) => {
      const transcript = ev.results[0]?.[0]?.transcript ?? "";
      if (transcript) setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const sendMessage = async (textToSend: string) => {
    const clean = textToSend.trim();
    if (!clean || streaming) return;

    const historyPayload = messages.map((m) => ({ role: m.role, content: m.content }));
    setMessages((prev) => [...prev, { role: "user", content: clean }]);
    setInput("");
    setStreaming(true);
    setLiveTraces([]);

    const collectedTraces: AgentToolTrace[] = [];

    await api.streamAgentChat(clean, historyPayload, {
      onTrace: (trace) => {
        collectedTraces.push(trace);
        setLiveTraces([...collectedTraces]);
        if (trace.tool === "add_to_cart" || trace.tool === "preview_order") {
          onCartUpdated();
        }
        if (trace.tool === "place_order" && trace.ok) {
          onCartUpdated();
          onOrderPlaced();
        }
      },
      onText: () => {
        // Rendered cleanly in onDone to keep markdown/whitespace intact
      },
      onDone: ({ reply, traces }) => {
        const finalText = reply || "Done.";
        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: finalText, traces },
        ]);
        setLiveTraces([]);
        setStreaming(false);
        speak(finalText);
      },
      onError: (msg) => {
        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: `Error: ${msg}`, traces: collectedTraces },
        ]);
        setLiveTraces([]);
        setStreaming(false);
      },
    });
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  return (
    <div className="flex h-[calc(100vh-140px)] min-h-[520px] flex-col rounded-lg border border-[#E8E6E1] bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8E6E1] px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-[#141413]">Genie Ordering Agent</h2>
          <p className="text-xs text-[#57534E]">
            English & Hinglish · tool trace verified · preview required before checkout
          </p>
        </div>

        <label className="flex items-center gap-1.5 text-xs text-[#57534E]">
          <input
            type="checkbox"
            checked={speakReplies}
            onChange={(e) => setSpeakReplies(e.target.checked)}
            className="accent-[#D94E1F]"
          />
          Speak replies
        </label>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {messages.length === 0 && context && (
          <div className="space-y-3 rounded border border-[#E8E6E1] bg-[#FAFAF8] p-4">
            <p className="text-xs font-medium uppercase tracking-wider text-[#78716C]">
              {context.meal_window} suggestions · {context.city}
            </p>
            <div className="flex flex-wrap gap-2">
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
          <div
            key={idx}
            className={`space-y-2 ${m.role === "user" ? "ml-auto max-w-[80%]" : "max-w-[90%]"}`}
          >
            <div
              className={`rounded-lg border px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                m.role === "user"
                  ? "border-[#141413] bg-[#141413] text-[#FAFAF8]"
                  : "border-[#E8E6E1] bg-[#FAFAF8] text-[#141413]"
              }`}
            >
              {m.content}
            </div>

            {m.traces && m.traces.length > 0 && (
              <div className="space-y-1 pl-1">
                {m.traces.map((t, tIdx) => (
                  <div
                    key={tIdx}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#E8E6E1] bg-white px-2.5 py-1 text-[11px]"
                  >
                    <span className={t.ok ? "font-medium text-[#1E6F50]" : "font-medium text-[#B91C1C]"}>
                      {t.ok ? "OK" : t.errorCode ?? "ERR"} · {t.tool}
                    </span>
                    <span className="truncate text-[#57534E]">{t.summary}</span>
                    <span className="font-num text-[#78716C]">{t.latencyMs}ms</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}

        {streaming && (
          <div className="space-y-1.5 rounded-lg border border-[#E8E6E1] bg-[#FAFAF8] p-3">
            <p className="text-xs font-medium text-[#57534E]">Executing guarded tools...</p>
            {liveTraces.map((t, idx) => (
              <div key={idx} className="flex items-center justify-between text-[11px]">
                <span className={t.ok ? "text-[#1E6F50]" : "text-[#B91C1C]"}>
                  {t.tool} — {t.summary}
                </span>
                <span className="font-num text-[#78716C]">{t.latencyMs}ms</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <form onSubmit={handleSubmit} className="flex items-center gap-2 border-t border-[#E8E6E1] p-3">
        <button
          type="button"
          onClick={toggleVoiceInput}
          className={`rounded border px-3 py-2 text-xs font-medium ${
            listening
              ? "border-[#D94E1F] bg-[#D94E1F] text-white"
              : "border-[#E8E6E1] bg-[#FAFAF8] text-[#141413]"
          }`}
        >
          {listening ? "Stop" : "Voice"}
        </button>

        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask Genie in English or Hinglish..."
          className="flex-1 rounded border border-[#E8E6E1] bg-[#FAFAF8] px-3 py-2 text-sm focus:border-[#141413] focus:outline-none"
        />

        <button
          type="submit"
          disabled={streaming || !input.trim()}
          className="rounded bg-[#D94E1F] px-4 py-2 text-sm font-medium text-white hover:bg-[#C2441A] disabled:opacity-50"
        >
          Send
        </button>
      </form>
    </div>
  );
}
