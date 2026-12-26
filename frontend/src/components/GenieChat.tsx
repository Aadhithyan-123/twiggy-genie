import { motion } from "motion/react";
import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type FormEvent,
  type ReactNode,
  type SetStateAction,
} from "react";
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
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
}

type VoiceStage = "idle" | "listening" | "review";

function renderCleanText(text: string): ReactNode {
  // Parse **bold** into <strong> and `code` into styled span so raw ** stars never appear
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code key={idx} className="rounded bg-black/5 px-1 py-0.5 font-mono text-[12px]">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function stripForSpeech(text: string): string {
  // Speak EVERYTHING shown on screen cleanly, converting bullets into natural pauses
  const cleanedLines = text
    .split("\n")
    .map((l) => l.trim().replace(/^[-•*]\s+/, ""))
    .filter((l) => l.length > 0);

  return cleanedLines
    .join(". ")
    .replace(/\*\*/g, "")
    .replace(/`/g, "")
    .replace(/\(\s*cnf_[a-z0-9]+\s*\)/gi, "")
    .replace(/\bcnf_[a-z0-9]+\b/gi, "")
    .replace(/\bID\s+[a-f0-9-]{6,}\b/gi, "")
    .replace(/\([a-f0-9]{8}\)/gi, "")
    .replace(/\b[a-f0-9]{8}-[a-f0-9-]{27}\b/gi, "")
    .replace(/—/g, ",")
    .replace(/₹(\d+)/g, "$1 rupees")
    .replace(/(\d+)m\s+ETA/gi, "$1 minutes")
    .replace(/\s+/g, " ")
    .replace(/\.\s*\./g, ".")
    .trim();
}

function splitSpeechChunks(text: string, maxLen = 200): string[] {
  const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);
  const chunks: string[] = [];
  let current = "";
  for (const s of sentences) {
    if ((current + " " + s).trim().length <= maxLen) {
      current = (current + " " + s).trim();
    } else {
      if (current) chunks.push(current);
      if (s.length <= maxLen) {
        current = s;
      } else {
        const words = s.split(" ");
        let part = "";
        for (const w of words) {
          if ((part + " " + w).trim().length <= maxLen) {
            part = (part + " " + w).trim();
          } else {
            if (part) chunks.push(part);
            part = w;
          }
        }
        current = part;
      }
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function buildAutoMoodSuggestions(
  context: ContextSuggestion | null,
  diet: UserProfile["diet"],
  city: string,
): { badge: string; label: string; chips: string[] } {
  const h = new Date().getHours();
  const temp = context?.temp_c ?? 26;
  const weather = (context?.weather ?? "Clear").toLowerCase();
  const isRainy = /rain|drizzle|thunder|storm|shower/.test(weather);
  const isCold = temp <= 22;
  const isHot = temp >= 30;
  const d = diet === "nonveg" ? "nonveg" : diet;

  if (isRainy) {
    return {
      badge: "RAINY",
      label: `Rainy · ${temp}°C`,
      chips: [
        `Warm ${d} curry and naan in ${city}`,
        `Hot dosa and sambar in ${city}`,
        `Warm ${d} biryani in ${city}`,
      ],
    };
  }
  if (isCold) {
    return {
      badge: "CHILLY",
      label: `Cool · ${temp}°C`,
      chips: [
        `Warm ${d} curry and naan in ${city}`,
        `Hot dosa and sambar in ${city}`,
        `Warm biryani in ${city}`,
      ],
    };
  }
  if (isHot) {
    return {
      badge: "WARM",
      label: `Sunny · ${temp}°C`,
      chips: [
        `Light ${d} meals in ${city}`,
        `Idli and sambar in ${city}`,
        `Healthy bowls in ${city}`,
      ],
    };
  }
  if (h >= 5 && h < 11) {
    return {
      badge: "MORNING",
      label: `Breakfast · ${temp}°C`,
      chips: [
        `Crispy dosa and idli in ${city}`,
        `Light breakfast in ${city}`,
        `Idli sambar in ${city}`,
      ],
    };
  }
  if (h >= 11 && h < 16) {
    return {
      badge: "AFTERNOON",
      label: `Lunch · ${temp}°C`,
      chips: [
        `Top-rated ${d} biryani in ${city}`,
        `Curry and naan lunch in ${city}`,
        `South Indian dosa in ${city}`,
      ],
    };
  }
  if (h >= 16 && h < 19) {
    return {
      badge: "EVENING",
      label: `Snacks · ${temp}°C`,
      chips: [
        `Crispy dosa in ${city}`,
        `Starters and rolls in ${city}`,
        `Light evening bites in ${city}`,
      ],
    };
  }
  if (h >= 19 && h < 23) {
    return {
      badge: "DINNER",
      label: `Dinner · ${temp}°C`,
      chips: [
        `Top-rated ${d} biryani in ${city}`,
        `Curry and naan in ${city}`,
        `Hot dosa and sambar in ${city}`,
      ],
    };
  }
  return {
    badge: "LATE NIGHT",
    label: `Late Night · ${temp}°C`,
    chips: [
      `Open ${d} biryani in ${city}`,
      `Prawn curry in ${city}`,
      `Hot dosa in ${city}`,
    ],
  };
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
  const [openTraceIdx, setOpenTraceIdx] = useState<Record<number, boolean>>({});
  const [voiceStage, setVoiceStage] = useState<VoiceStage>("idle");
  const [speakReplies, setSpeakReplies] = useState(false);
  const [callMode, setCallMode] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const [voiceLang, setVoiceLang] = useState<"en-IN" | "hi-IN">("en-IN");
  const [genieSpeaking, setGenieSpeaking] = useState(false);
  const [orderPlacedCard, setOrderPlacedCard] = useState<{
    summary: string;
    orderId?: string;
  } | null>(null);
  const [liveOrderBanner, setLiveOrderBanner] = useState<{
    orderId: string;
    status: string;
    etaMins: number;
    restaurantName?: string;
  } | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const baseInputRef = useRef<string>("");
  const callModeRef = useRef(false);
  const voiceLangRef = useRef<"en-IN" | "hi-IN">("en-IN");
  const lastSpokenTextRef = useRef<string>("");
  const listenCooldownRef = useRef<number | null>(null);
  const silenceTimerRef = useRef<number | null>(null);
  const inputRef = useRef<string>("");
  const streamingRef = useRef(false);
  const genieSpeakingRef = useRef(false);
  const bargeStreamRef = useRef<MediaStream | null>(null);
  const bargeCtxRef = useRef<AudioContext | null>(null);
  const bargeIntervalRef = useRef<number | null>(null);
  const speechQueueRef = useRef<string[]>([]);
  const speechGenRef = useRef<number>(0);
  const sendMessageRef = useRef<(text: string) => Promise<void>>(async () => {});
  const inactivityTimerRef = useRef<number | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const seenSseKeysRef = useRef<Set<string>>(new Set());
  const activeStreamsRef = useRef<Map<string, () => void>>(new Map());
  const lastConsumedPromptRef = useRef<string | null>(null);

  useEffect(() => {
    callModeRef.current = callMode;
    if (inactivityTimerRef.current !== null) {
      window.clearTimeout(inactivityTimerRef.current);
      inactivityTimerRef.current = null;
    }
    if (callMode) {
      inactivityTimerRef.current = window.setTimeout(() => {
        if (callModeRef.current) {
          setCallMode(false);
          callModeRef.current = false;
          stopAllSpeechAndMic();
          setVoiceNote("Live call ended after 3 minutes of inactivity.");
        }
      }, 180000);
    }
  }, [callMode]);

  useEffect(() => {
    voiceLangRef.current = voiceLang;
  }, [voiceLang]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, liveText, streaming]);

  useEffect(() => {
    void api
      .orders()
      .then((res) => {
        const active = res.orders.find(
          (o) => o.status !== "DELIVERED" && o.status !== "CANCELLED",
        );
        if (active) {
          setLiveOrderBanner({
            orderId: active.id,
            status: active.status,
            etaMins: active.eta_mins,
            restaurantName: active.restaurant_name ?? active.restaurant_id,
          });
          subscribeOrderUpdates(active.id, active.restaurant_name ?? active.restaurant_id);
        }
      })
      .catch(() => {});
    return () => {
      stopAllSpeechAndMic();
      for (const stop of activeStreamsRef.current.values()) stop();
      activeStreamsRef.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!pendingPrompt || streaming) return;
    if (lastConsumedPromptRef.current === pendingPrompt) return;
    lastConsumedPromptRef.current = pendingPrompt;
    const text = pendingPrompt;
    onPendingPromptConsumed?.();
    void sendMessage(text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingPrompt, streaming]);

  const stopBargeInMonitor = () => {
    if (bargeIntervalRef.current !== null) {
      window.clearInterval(bargeIntervalRef.current);
      bargeIntervalRef.current = null;
    }
    if (bargeCtxRef.current) {
      void bargeCtxRef.current.close().catch(() => {});
      bargeCtxRef.current = null;
    }
    if (bargeStreamRef.current) {
      for (const track of bargeStreamRef.current.getTracks()) {
        track.stop();
      }
      bargeStreamRef.current = null;
    }
  };

  const stopSpeaking = () => {
    speechGenRef.current += 1;
    speechQueueRef.current = [];
    stopBargeInMonitor();
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    genieSpeakingRef.current = false;
    setGenieSpeaking(false);
  };

  const startBargeInMonitor = () => {
    stopBargeInMonitor();
    if (
      !callModeRef.current ||
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof window === "undefined"
    ) {
      return;
    }
    const AudioCtx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const startedAt = Date.now();
    void navigator.mediaDevices
      .getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      })
      .then((stream) => {
        if (!callModeRef.current || !genieSpeakingRef.current) {
          for (const t of stream.getTracks()) t.stop();
          return;
        }
        bargeStreamRef.current = stream;
        const ctx = new AudioCtx();
        bargeCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        source.connect(analyser);
        const data = new Uint8Array(analyser.fftSize);
        let loudFrames = 0;
        let baselineSamples: number[] = [];
        let baselineRms = 0.03;

        bargeIntervalRef.current = window.setInterval(() => {
          if (!callModeRef.current || !genieSpeakingRef.current) {
            stopBargeInMonitor();
            return;
          }
          analyser.getByteTimeDomainData(data);
          let sumSq = 0;
          for (let i = 0; i < data.length; i += 1) {
            const norm = (data[i] - 128) / 128;
            sumSq += norm * norm;
          }
          const rms = Math.sqrt(sumSq / data.length);
          const elapsed = Date.now() - startedAt;

          // Calibrate speaker/room baseline between 160ms and 800ms
          if (elapsed < 160) return;
          if (elapsed < 800) {
            baselineSamples.push(rms);
            const avg = baselineSamples.reduce((a, b) => a + b, 0) / baselineSamples.length;
            baselineRms = Math.max(0.025, avg);
            return;
          }

          const triggerThreshold = Math.max(0.1, Math.min(0.24, baselineRms * 2.5));
          if (rms > triggerThreshold) {
            loudFrames += 1;
            if (loudFrames >= 4) {
              // Adaptive speech energy detected above Genie's speaker baseline — interrupt immediately!
              stopSpeaking();
              lastSpokenTextRef.current = "";
              startCallListenTurn();
            }
          } else {
            loudFrames = 0;
          }
        }, 80);
      })
      .catch(() => {
        // Mic permission denied or unavailable; manual Interrupt button still works
      });
  };

  const stopMic = () => {
    const rec = recognitionRef.current;
    if (rec) {
      rec.onresult = null;
      rec.onend = null;
      rec.onerror = null;
      try {
        rec.stop();
      } catch {
        // ignore already stopped
      }
      recognitionRef.current = null;
    }
  };

  const stopAllSpeechAndMic = () => {
    if (listenCooldownRef.current !== null) {
      window.clearTimeout(listenCooldownRef.current);
      listenCooldownRef.current = null;
    }
    if (silenceTimerRef.current !== null) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    stopSpeaking();
    setGenieSpeaking(false);
    stopMic();
    setVoiceStage("idle");
  };

  const subscribeOrderUpdates = (orderId: string, restaurantName?: string) => {
    if (activeStreamsRef.current.has(orderId)) return;
    const stop = api.streamOrder(orderId, (event, data) => {
      if (event === "status" && data.status) {
        const key = `${orderId}:${data.status}`;
        if (seenSseKeysRef.current.has(key)) return;
        seenSseKeysRef.current.add(key);
        const shortId = orderId.slice(0, 8);
        const eta = typeof data.eta_mins === "number" ? data.eta_mins : 0;
        const prettyStatus = data.status.replaceAll("_", " ");
        setLiveOrderBanner({
          orderId,
          status: data.status,
          etaMins: eta,
          restaurantName,
        });
        setMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            content:
              data.status === "DELIVERED"
                ? `**Live Order Update:** Order \`${shortId}\`${restaurantName ? ` from **${restaurantName}**` : ""} has been **DELIVERED**. Enjoy your meal!`
                : data.status === "CANCELLED"
                  ? `**Live Order Update:** Order \`${shortId}\`${restaurantName ? ` from **${restaurantName}**` : ""} was **CANCELLED**.`
                  : `**Live Order Update:** Order \`${shortId}\`${restaurantName ? ` from **${restaurantName}**` : ""} is now **${prettyStatus}**${eta > 0 ? ` · ETA ~${eta}m` : ""}.`,
          },
        ]);
        onOrdersRefresh();
      }
      if (event === "done") {
        activeStreamsRef.current.delete(orderId);
        stop();
      }
    });
    activeStreamsRef.current.set(orderId, stop);
  };

  const getSpeechCtor = () => {
    if (typeof window === "undefined") return null;
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
  };

  const startCallListenTurn = () => {
    const Ctor = getSpeechCtor();
    if (!Ctor || !callModeRef.current) return;
    stopMic();
    const rec = new Ctor();
    rec.lang = voiceLangRef.current;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    let latestTranscript = "";
    let alreadySubmitted = false;
    const submitIfReady = () => {
      if (alreadySubmitted) return;
      const text = (latestTranscript || inputRef.current).trim();
      if (!text || streamingRef.current || !callModeRef.current) return;
      alreadySubmitted = true;
      if (silenceTimerRef.current !== null) {
        window.clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = null;
      }
      stopMic();
      setVoiceStage("idle");
      void sendMessageRef.current(text);
    };
    const INCOMPLETE_TAIL_RE = /\b(from|at|in|on|with|and|or|for|of|the|a|an|to|my|some|want|order|add|show|get|give|have|like|near)\s*$/i;
    rec.onresult = (ev) => {
      const parts: string[] = [];
      let hasPendingInterim = false;
      for (let i = 0; i < ev.results.length; i += 1) {
        const res = ev.results[i];
        const piece = res?.[0]?.transcript?.trim();
        if (piece) parts.push(piece);
        if (res && res.isFinal === false) hasPendingInterim = true;
      }
      const combined = parts.join(" ").trim();
      if (!combined) return;
      latestTranscript = combined;
      inputRef.current = combined;
      setInput(combined);
      // Wait longer if speech is still interim or ends with a connector word (e.g. "chicken from...")
      const pauseMs = INCOMPLETE_TAIL_RE.test(combined)
        ? 3000
        : hasPendingInterim
          ? 2600
          : 2200;
      if (silenceTimerRef.current !== null) {
        window.clearTimeout(silenceTimerRef.current);
      }
      silenceTimerRef.current = window.setTimeout(submitIfReady, pauseMs);
    };
    rec.onend = () => {
      if (silenceTimerRef.current !== null) {
        window.clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = null;
      }
      recognitionRef.current = null;
      setVoiceStage("idle");
      if (alreadySubmitted) return;
      const text = (latestTranscript || inputRef.current).trim();
      if (callModeRef.current && text.length > 0 && !streamingRef.current) {
        // Give user a short grace window only if recognizer ended mid-phrase
        const graceMs = INCOMPLETE_TAIL_RE.test(text) ? 1200 : 350;
        silenceTimerRef.current = window.setTimeout(submitIfReady, graceMs);
      } else if (callModeRef.current && !window.speechSynthesis?.speaking && !streamingRef.current) {
        listenCooldownRef.current = window.setTimeout(() => {
          if (callModeRef.current && !window.speechSynthesis?.speaking && !streamingRef.current) {
            startCallListenTurn();
          }
        }, 450);
      }
    };
    rec.onerror = () => {
      recognitionRef.current = null;
      setVoiceStage("idle");
      if (callModeRef.current && !window.speechSynthesis?.speaking && !streamingRef.current) {
        listenCooldownRef.current = window.setTimeout(() => {
          if (callModeRef.current && !window.speechSynthesis?.speaking && !streamingRef.current) {
            startCallListenTurn();
          }
        }, 600);
      }
    };
    recognitionRef.current = rec;
    setVoiceStage("listening");
    try {
      rec.start();
    } catch {
      setVoiceStage("idle");
      if (callModeRef.current && !streamingRef.current) {
        listenCooldownRef.current = window.setTimeout(() => {
          if (callModeRef.current && !streamingRef.current && !genieSpeakingRef.current) {
            try {
              rec.start();
              setVoiceStage("listening");
            } catch {
              // ignore second busy error
            }
          }
        }, 350);
      }
    }
  };

  const speak = (text: string, resumeCallAfter = false) => {
    if (
      (!speakReplies && !resumeCallAfter) ||
      typeof window === "undefined" ||
      !("speechSynthesis" in window)
    ) {
      if (resumeCallAfter && callModeRef.current) {
        startCallListenTurn();
      }
      return;
    }
    if (listenCooldownRef.current !== null) {
      window.clearTimeout(listenCooldownRef.current);
      listenCooldownRef.current = null;
    }
    // Always pause mic while Genie speaks so laptop/phone speakers NEVER loop back into recognition
    stopMic();
    setVoiceStage("idle");
    window.speechSynthesis.cancel();
    const spokenText = stripForSpeech(text);
    lastSpokenTextRef.current = spokenText;
    if (!spokenText) {
      setGenieSpeaking(false);
      if (resumeCallAfter && callModeRef.current) {
        listenCooldownRef.current = window.setTimeout(() => {
          if (callModeRef.current) startCallListenTurn();
        }, 350);
      }
      return;
    }
    const chunks = splitSpeechChunks(spokenText, 200);
    speechQueueRef.current = chunks;
    const myGen = speechGenRef.current + 1;
    speechGenRef.current = myGen;
    genieSpeakingRef.current = true;
    setGenieSpeaking(true);

    if (resumeCallAfter && callModeRef.current) {
      startBargeInMonitor();
    }

    const speakNext = () => {
      if (speechGenRef.current !== myGen) return;
      const nextChunk = speechQueueRef.current.shift();
      if (!nextChunk) {
        stopBargeInMonitor();
        genieSpeakingRef.current = false;
        setGenieSpeaking(false);
        if (resumeCallAfter && callModeRef.current) {
          listenCooldownRef.current = window.setTimeout(() => {
            if (callModeRef.current) startCallListenTurn();
          }, 450);
        }
        return;
      }
      const utterance = new SpeechSynthesisUtterance(nextChunk);
      utterance.lang = voiceLangRef.current;
      utterance.rate = 1.06;
      utterance.onend = () => {
        if (speechGenRef.current !== myGen) return;
        speakNext();
      };
      utterance.onerror = () => {
        if (speechGenRef.current !== myGen) return;
        stopBargeInMonitor();
        genieSpeakingRef.current = false;
        setGenieSpeaking(false);
        if (resumeCallAfter && callModeRef.current) {
          listenCooldownRef.current = window.setTimeout(() => {
            if (callModeRef.current) startCallListenTurn();
          }, 450);
        }
      };
      window.speechSynthesis.speak(utterance);
    };

    speakNext();
  };

  const toggleCallMode = () => {
    if (callMode) {
      setCallMode(false);
      callModeRef.current = false;
      stopAllSpeechAndMic();
      setVoiceNote(null);
      return;
    }
    const Ctor = getSpeechCtor();
    if (!Ctor) {
      setVoiceNote("Live voice call requires Chrome, Edge, or Safari.");
      return;
    }
    setVoiceNote(null);
    setSpeakReplies(true);
    setCallMode(true);
    callModeRef.current = true;
    stopSpeaking();
    startCallListenTurn();
  };

  // 3-tap voice mic (always interrupts Genie speech immediately!)
  const handleVoiceMicClick = () => {
    stopSpeaking();
    if (callMode) {
      setCallMode(false);
      callModeRef.current = false;
    }
    if (voiceStage === "listening") {
      stopMic();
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
    const Ctor = getSpeechCtor();
    if (!Ctor) {
      setVoiceNote("Voice input requires Chrome, Edge, or Safari with Web Speech API.");
      return;
    }
    setVoiceNote(null);
    const rec = new Ctor();
    rec.lang = voiceLangRef.current;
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
    if (!clean || streamingRef.current) return;

    streamingRef.current = true;
    inputRef.current = "";
    stopSpeaking();
    stopMic();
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
    let handledTerminal = false;

    try {
      await api.streamAgentChat(clean, historyPayload, {
        onTrace: (trace) => {
          collectedTraces.push(trace);
          setLiveTraces((prev) => [...prev, trace]);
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
            void api
              .orders()
              .then((res) => {
                const latest = res.orders[0];
                if (latest) {
                  setOrderPlacedCard({
                    summary: `Order ${latest.id.slice(0, 8)} at ${latest.restaurant_name ?? latest.restaurant_id} (₹${latest.total_amount})`,
                    orderId: latest.id,
                  });
                  subscribeOrderUpdates(latest.id, latest.restaurant_name ?? latest.restaurant_id);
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
          handledTerminal = true;
          const finalText = reply || "Done.";
          setMessages((prev) => [...prev, { role: "assistant", content: finalText, traces }]);
          setLiveText("");
          setLiveTraces([]);
          streamingRef.current = false;
          setStreaming(false);
          speak(finalText, callModeRef.current);
        },
        onError: (msg) => {
          handledTerminal = true;
          setMessages((prev) => [
            ...prev,
            { role: "assistant", content: `Error: ${msg}`, traces: collectedTraces },
          ]);
          setLiveText("");
          setLiveTraces([]);
          streamingRef.current = false;
          setStreaming(false);
          if (callModeRef.current) {
            listenCooldownRef.current = window.setTimeout(() => {
              if (callModeRef.current && !streamingRef.current) startCallListenTurn();
            }, 600);
          }
        },
      });
    } catch (err) {
      if (!handledTerminal) {
        handledTerminal = true;
        const msg = err instanceof Error ? err.message : "Network error while contacting Genie.";
        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: `Error: ${msg}`, traces: collectedTraces },
        ]);
        setLiveText("");
      }
    } finally {
      streamingRef.current = false;
      setStreaming(false);
      if (!handledTerminal) {
        setLiveText("");
      }
    }
  };

  sendMessageRef.current = sendMessage;

  const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant");
  const showQuickConfirm =
    !streaming &&
    Boolean(lastAssistant?.traces?.some((t) => (t.name ?? t.tool) === "preview_order" && t.ok));

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  const baseMood = buildAutoMoodSuggestions(context, user.diet, user.city);
  const cityLower = user.city.toLowerCase();
  const citySpecial =
    cityLower === "hyderabad"
      ? `Hyderabadi biryani in ${user.city}`
      : cityLower === "chennai"
        ? `Crispy dosa and sambar in ${user.city}`
        : cityLower === "mumbai"
          ? `Street snacks and chaat in ${user.city}`
          : cityLower === "delhi"
            ? `North Indian curry and naan in ${user.city}`
            : cityLower === "pune"
              ? `Spicy thali or snacks in ${user.city}`
              : `Filter coffee & tiffin in ${user.city}`;
  const extraSuggestions = [
    citySpecial,
    user.budget
      ? `Safe ${user.diet === "nonveg" ? "non-veg" : user.diet} options under ₹${user.budget} in ${user.city}`
      : `Top-rated restaurants in ${user.city}`,
    `Suggest ${user.diet === "nonveg" ? "non-vegetarian" : user.diet} dishes near me`,
    `Something like naan and curries in ${user.city}`,
    `View my cart`,
  ];
  const autoMood = {
    ...baseMood,
    chips: Array.from(new Set([...baseMood.chips, ...extraSuggestions])).slice(0, 8),
  };
  const favDish = context?.memory?.topDishName ?? null;
  const favOrderCount = context?.memory?.orderCount ?? 0;
  const favRest = context?.memory?.lastRestaurantName ?? null;
  const favBadgeText =
    favOrderCount === 0
      ? `Most Ordered in ${user.city} Favourite: ${favDish}`
      : favOrderCount === 1
        ? `Your Recent Order: ${favDish}`
        : `Most Frequently Ordered: ${favDish}`;

  const voiceButtonStyle =
    voiceStage === "listening"
      ? "border-[#D94E1F] bg-[#D94E1F] text-white"
      : voiceStage === "review"
        ? "border-[#B91C1C] bg-[#FCEEEE] text-[#B91C1C] hover:bg-[#B91C1C] hover:text-white"
        : "border-[#E8E6E1] bg-white text-[#141413] hover:border-[#141413]/40";

  return (
    <div className="flex h-[calc(100vh-215px)] min-h-[420px] flex-col rounded-xl border border-[#E8E6E1] bg-[#FAFAF8]">
      {/* Header */}
      <div className="rounded-t-xl border-b border-[#E8E6E1] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <h2 className="font-editorial text-lg font-semibold text-[#141413]">Genie</h2>
            {favDish && (
              <button
                type="button"
                disabled={streaming}
                onClick={() =>
                  void sendMessage(favRest ? `Order ${favDish} from ${favRest}` : `Reorder ${favDish}`)
                }
                title={
                  favOrderCount === 0
                    ? `Most popular pick in ${user.city} (updates to your favorite after your first order)`
                    : `Your most ordered dish in ${user.city}`
                }
                className="inline-flex items-center gap-1 rounded-full border border-[#F0D39A] bg-[#FEF9EE] px-2.5 py-0.5 text-[11px] font-semibold text-[#9A5B06] transition-colors hover:bg-[#FDEFC8]"
              >
                <span aria-hidden="true">★</span>
                <span>{favBadgeText}</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {/* Voice language toggle: English (India) vs Hindi (India) */}
            <div className="inline-flex h-8 overflow-hidden rounded-full border border-[#E8E6E1] bg-[#FAFAF8] text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setVoiceLang("en-IN")}
                title="Voice language: English / Hinglish (en-IN)"
                className={`px-2.5 transition-colors ${
                  voiceLang === "en-IN" ? "bg-[#141413] text-white" : "text-[#5C5A55] hover:text-[#141413]"
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setVoiceLang("hi-IN")}
                title="Voice language: Hindi (hi-IN)"
                className={`px-2.5 transition-colors ${
                  voiceLang === "hi-IN" ? "bg-[#E85D04] text-white" : "text-[#5C5A55] hover:text-[#141413]"
                }`}
              >
                हिं
              </button>
            </div>
            {/* Live Voice Call Mode Button */}
            <button
              type="button"
              onClick={toggleCallMode}
              title={callMode ? "End live voice call" : "Start live voice call with Genie"}
              aria-label={callMode ? "End live voice call" : "Start live voice call"}
              className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[11px] font-semibold transition-colors ${
                callMode
                  ? "border-[#B91C1C] bg-[#B91C1C] text-white"
                  : "border-[#1E6F50]/30 bg-[#EDF6F2] text-[#1E6F50] hover:bg-[#1E6F50] hover:text-white"
              }`}
            >
              <svg
                className={`h-3.5 w-3.5 ${callMode ? "animate-pulse" : ""}`}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
              </svg>
              <span>{callMode ? "End Call" : "Live"}</span>
            </button>

            {/* Speaker icon toggle instead of "Voice output" text */}
            <button
              type="button"
              onClick={() => {
                if (speakReplies) stopSpeaking();
                setSpeakReplies((prev) => !prev);
              }}
              aria-label={speakReplies ? "Mute Genie voice" : "Unmute Genie voice"}
              title={speakReplies ? "Genie voice ON (click to mute)" : "Genie voice OFF (click to enable)"}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-full border transition-colors ${
                speakReplies
                  ? "border-[#E85D04] bg-[#FFF5F1] text-[#E85D04]"
                  : "border-[#E8E6E1] bg-white text-[#5C5A55] hover:border-[#141413]/40"
              }`}
            >
              {speakReplies ? (
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                  <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                  <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
                </svg>
              ) : (
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                  <line x1="23" y1="9" x2="17" y2="15" />
                  <line x1="17" y1="9" x2="23" y2="15" />
                </svg>
              )}
            </button>
          </div>
        </div>

        {/* Auto Weather & Time Suggestions */}
        <div className="flex flex-wrap items-center gap-1.5 border-t border-[#E8E6E1]/70 bg-[#FAFAF8] px-4 py-2">
          <span className="rounded bg-[#E85D04] px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">
            {autoMood.badge}
          </span>
          <span className="text-[11px] font-medium text-[#5C5A55]">
            {autoMood.label}:
          </span>
          {autoMood.chips.map((s) => (
            <button
              key={`mood-${s}`}
              type="button"
              disabled={streaming}
              onClick={() => void sendMessage(s)}
              className="rounded-full border border-[#E8E6E1] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#141413] hover:border-[#E85D04] hover:text-[#E85D04] disabled:opacity-50"
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {liveOrderBanner && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E6F50]/25 bg-[#EDF6F2] px-4 py-2 text-[11px]">
          <div className="flex items-center gap-2 text-[#141413]">
            <span
              className={`h-2 w-2 rounded-full ${
                liveOrderBanner.status === "DELIVERED"
                  ? "bg-[#1E6F50]"
                  : liveOrderBanner.status === "CANCELLED"
                    ? "bg-[#B91C1C]"
                    : "animate-pulse bg-[#E85D04]"
              }`}
            />
            <span className="font-semibold uppercase tracking-wide text-[#1E6F50]">
              Live SSE
            </span>
            <span>
              Order <code className="font-mono">{liveOrderBanner.orderId.slice(0, 8)}</code>
              {liveOrderBanner.restaurantName ? ` · ${liveOrderBanner.restaurantName}` : ""} —{" "}
              <strong>{liveOrderBanner.status.replaceAll("_", " ")}</strong>
              {liveOrderBanner.status !== "DELIVERED" && liveOrderBanner.status !== "CANCELLED" && liveOrderBanner.etaMins > 0
                ? ` · ETA ~${liveOrderBanner.etaMins}m`
                : ""}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onOrderPlaced(liveOrderBanner.orderId)}
            className="rounded-md bg-[#1E6F50] px-2.5 py-0.5 text-[10px] font-semibold text-white hover:bg-[#17573E]"
          >
            Track Order
          </button>
        </div>
      )}

      {/* Chat Messages Area (WhatsApp-style left/right bubbles, collapsible tool trace) */}
      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
        {messages.length === 0 && (
          <div className="mx-auto max-w-md rounded-xl border border-[#E8E6E1] bg-white p-4 text-center shadow-sm">
            <p className="text-xs font-semibold text-[#141413]">
              Ask Genie in English, Hindi, or Hinglish
            </p>
            <p className="mt-1 text-[11px] text-[#5C5A55]">
              Try &ldquo;ek masala dosa&rdquo;, &ldquo;Order crab masala from Sweet Express 40&rdquo;, or tap a suggestion above.
            </p>
          </div>
        )}

        {messages.map((m, idx) => {
          const isUser = m.role === "user";
          return (
            <motion.div
              key={idx}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.16 }}
              className={`flex ${isUser ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed shadow-sm ${
                  isUser
                    ? "rounded-br-sm bg-[#E85D04] text-white"
                    : "rounded-bl-sm border border-[#E8E6E1] bg-white text-[#141413]"
                }`}
              >
                <div className="whitespace-pre-wrap">{renderCleanText(m.content)}</div>
                {!isUser && m.traces && m.traces.length > 0 && (() => {
                  const isOpen = Boolean(openTraceIdx[idx]);
                  const totalMs = m.traces.reduce((acc, t) => acc + (t.latencyMs ?? 0), 0);
                  return (
                    <div className="mt-2 border-t border-[#E8E6E1] pt-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setOpenTraceIdx((prev) => ({ ...prev, [idx]: !prev[idx] }))
                        }
                        className="inline-flex items-center gap-1.5 rounded-full border border-[#E8E6E1] bg-[#FAFAF8] px-2.5 py-0.5 text-[10px] font-medium text-[#5C5A55] transition-colors hover:border-[#141413]/30 hover:text-[#141413]"
                      >
                        <span className="h-1.5 w-1.5 rounded-full bg-[#1E6F50]" />
                        <span>
                          MCP Tool trace ({m.traces.length}) · {totalMs}ms
                        </span>
                        <span aria-hidden="true">{isOpen ? "▾" : "▸"}</span>
                      </button>
                      {isOpen && (
                        <div className="mt-1.5 space-y-1.5">
                          {m.traces.map((t, ti) => {
                            const status = t.status ?? (t.ok ? "ok" : "error");
                            const badgeCls =
                              status === "ok"
                                ? "bg-[#EDF6F2] text-[#1E6F50] border-[#1E6F50]/30"
                                : status === "blocked"
                                  ? "bg-[#FEF6EA] text-[#92400E] border-[#B45309]/30"
                                  : "bg-[#FCEEEE] text-[#B91C1C] border-[#B91C1C]/30";
                            const toolName = t.name ?? t.tool;
                            return (
                              <div
                                key={`${toolName}-${ti}`}
                                className="rounded-lg border border-[#E8E6E1] bg-[#FAFAF8] p-2 text-[11px]"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-1.5">
                                  <div className="flex items-center gap-1.5">
                                    <span className={`rounded border px-1.5 py-0.5 text-[9px] font-bold uppercase ${badgeCls}`}>
                                      {status}
                                    </span>
                                    <code className="font-mono text-[11px] font-semibold text-[#141413]">
                                      {toolName}
                                    </code>
                                  </div>
                                  <span className="font-num text-[10px] text-[#5C5A55]">
                                    {t.latencyMs ?? 0}ms
                                  </span>
                                </div>
                                {t.summary && (
                                  <p className="mt-1 text-[11px] text-[#141413]">{t.summary}</p>
                                )}
                                {t.args && Object.keys(t.args).length > 0 && (
                                  <p className="mt-0.5 break-all font-mono text-[10px] text-[#5C5A55]">
                                    args: {JSON.stringify(t.args)}
                                  </p>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            </motion.div>
          );
        })}

        {streaming && (
          <div className="flex justify-start">
            <div className="max-w-[82%] rounded-2xl rounded-bl-sm border border-[#E8E6E1] bg-white px-3.5 py-2.5 text-sm leading-relaxed text-[#141413] shadow-sm">
              {liveTraces.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {liveTraces.map((t, ti) => {
                    const status = t.status ?? (t.ok ? "ok" : "error");
                    const dotCls =
                      status === "ok"
                        ? "bg-[#1E6F50]"
                        : status === "blocked"
                          ? "bg-[#B45309]"
                          : "bg-[#B91C1C]";
                    return (
                      <span
                        key={`live-${ti}`}
                        className="inline-flex items-center gap-1 rounded-full border border-[#E8E6E1] bg-[#FAFAF8] px-2 py-0.5 font-mono text-[10px] text-[#141413]"
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${dotCls}`} />
                        {t.name ?? t.tool} · {t.latencyMs ?? 0}ms
                      </span>
                    );
                  })}
                </div>
              )}
              {liveText ? (
                <div className="whitespace-pre-wrap">{renderCleanText(liveText)}</div>
              ) : (
                <span className="inline-flex items-center gap-1 text-xs text-[#5C5A55]">
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#E85D04]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#E85D04] [animation-delay:120ms]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#E85D04] [animation-delay:240ms]" />
                </span>
              )}
            </div>
          </div>
        )}

        {orderPlacedCard && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#1E6F50]/35 bg-[#EDF6F2] p-3.5">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#1E6F50]">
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
              className="rounded-md bg-[#1E6F50] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#17573E]"
            >
              Show Order
            </button>
          </div>
        )}

        {showQuickConfirm && (
          <div className="flex flex-wrap gap-2 pl-1">
            <button
              type="button"
              onClick={() => void sendMessage("Yes")}
              className="rounded-full bg-[#E85D04] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#CF5203]"
            >
              Yes, place order
            </button>
            <button
              type="button"
              onClick={() => void sendMessage("View my cart first.")}
              className="rounded-full border border-[#E8E6E1] bg-white px-3.5 py-1.5 text-xs font-medium text-[#141413]"
            >
              View cart
            </button>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Composer */}
      <div className="rounded-b-xl border-t border-[#E8E6E1] bg-white px-3 pt-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="rounded border border-[#1E6F50]/25 bg-[#EDF6F2] px-2 py-0.5 text-[10px] font-medium text-[#1E6F50]">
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
              className="rounded border border-[#B91C1C]/25 bg-[#FCEEEE] px-2 py-0.5 text-[10px] font-medium text-[#B91C1C]"
            >
              No: {a.replace("_", " ")}
            </span>
          ))}
          {user.budget && (
            <span className="font-num rounded border border-[#E8E6E1] bg-[#FAFAF8] px-2 py-0.5 text-[10px] font-medium text-[#141413]">
              ≤ ₹{user.budget}
            </span>
          )}
          <span className="rounded border border-[#B45309]/30 bg-[#FEF6EA] px-2 py-0.5 text-[10px] font-medium text-[#B45309]">
            Confirm &gt; ₹2,000
          </span>
        </div>

        {callMode && (
          <div className="mt-1.5 flex items-center justify-between gap-2 rounded-lg border border-[#1E6F50]/25 bg-[#EDF6F2] px-3 py-1.5 text-[11px] font-medium text-[#1E6F50]">
            <span className="inline-flex items-center gap-1.5">
              <span className={`h-2 w-2 rounded-full ${streaming || voiceStage === "listening" || genieSpeaking ? "animate-pulse bg-[#0F766E]" : "bg-[#0F766E]/50"}`} />
              {streaming
                ? "Thinking…"
                : genieSpeaking
                  ? "Speaking…"
                  : voiceStage === "listening"
                    ? "Listening… speak your full sentence (auto-sends after pause)"
                    : "Live ready — preparing mic…"}
            </span>
            {genieSpeaking && (
              <button
                type="button"
                onClick={() => {
                  stopSpeaking();
                  lastSpokenTextRef.current = "";
                  startCallListenTurn();
                }}
                className="rounded-full border border-[#B91C1C]/40 bg-white px-2.5 py-0.5 text-[10px] font-semibold text-[#B91C1C] hover:bg-[#B91C1C] hover:text-white"
              >
                Interrupt
              </button>
            )}
          </div>
        )}
        {!callMode && voiceNote && (
          <p className="pt-1.5 text-[11px] font-medium text-[#B45309]">{voiceNote}</p>
        )}

        <form onSubmit={handleSubmit} className="flex items-center gap-2 py-2.5">
          <button
            type="button"
            onClick={handleVoiceMicClick}
            aria-label={voiceStage === "listening" ? "Stop listening" : voiceStage === "review" ? "Clear voice text" : "Voice input"}
            title={
              voiceStage === "listening"
                ? "Tap to stop listening"
                : voiceStage === "review"
                  ? "Tap again to clear voice text"
                  : "Tap to speak (stops Genie talking immediately)"
            }
            className={`inline-flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full border transition-colors ${voiceButtonStyle}`}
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
              inputRef.current = e.target.value;
              setInput(e.target.value);
              if (voiceStage === "review" && e.target.value.trim().length === 0) {
                setVoiceStage("idle");
              }
            }}
            placeholder={
              voiceStage === "listening"
                ? "Listening..."
                : voiceStage === "review"
                  ? "Review text, Send, or tap Clear"
                  : "Message Genie in English, Hindi, or Hinglish..."
            }
            className="flex-1 rounded-full border border-[#E8E6E1] bg-[#FAFAF8] px-4 py-2 text-sm text-[#141413] focus:border-[#E85D04] focus:bg-white focus:outline-none"
          />

          <button
            type="submit"
            disabled={streaming || !input.trim()}
            onClick={(e) => {
              if (!streaming && input.trim()) {
                e.preventDefault();
                void sendMessage(input);
              }
            }}
            className="rounded-full bg-[#E85D04] px-4 py-2 text-sm font-semibold text-white hover:bg-[#CF5203] disabled:opacity-45"
          >
            Send
          </button>
        </form>
      </div>
    </div>
  );
}
