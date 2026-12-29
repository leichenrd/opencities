"use client";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import type { CityView, CompanionMood } from "opencities/engine";
import { useText } from "./text";

type GuideAction = { id: string; name: string; distanceM: number };
type GuideMessage = { role: "user" | "guide"; text: string; actions?: GuideAction[] };

type WalkerRef = {
  at: { x: number; y: number; z: number };
  facing: () => number;
  guideState: (mood: CompanionMood) => void;
  guideVisible: (on: boolean) => void;
};

const QUICK_PROMPTS = [
  "What's around me right now?",
  "Tell me the story of this city.",
  "Where should I fly next?",
];

export function Guide({
  placeId,
  placeName,
  walkerRef,
  cityRef,
  onFocusInput,
}: {
  placeId: string;
  placeName: string;
  walkerRef: RefObject<WalkerRef | null>;
  cityRef: RefObject<CityView | null>;
  onFocusInput?: () => void;
}) {
  const { language } = useText();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<GuideMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [voiceOn, setVoiceOn] = useState(true);
  const [autoTour, setAutoTour] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const interactionRef = useRef<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const lastProactivePos = useRef<{ x: number; z: number; at: number } | null>(null);
  const abortSpeakRef = useRef<AbortController | null>(null);

  const setMood = useCallback(
    (m: CompanionMood) => {
      walkerRef.current?.guideState(m);
    },
    [walkerRef],
  );

  const stopAudio = useCallback(() => {
    abortSpeakRef.current?.abort();
    abortSpeakRef.current = null;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = "";
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    setSpeaking(false);
    setMood("idle");
  }, [setMood]);

  const speak = useCallback(
    async (text: string) => {
      if (!text.trim()) return;
      stopAudio();
      const ctrl = new AbortController();
      abortSpeakRef.current = ctrl;
      setSpeaking(true);
      setMood("speaking");
      try {
        const res = await fetch("/api/guide/speak", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text }),
          signal: ctrl.signal,
        });
        if (!res.ok) throw new Error(`TTS HTTP ${res.status}`);
        const blob = await res.blob();
        if (ctrl.signal.aborted) return;
        const url = URL.createObjectURL(blob);
        audioUrlRef.current = url;
        const audio = new Audio(url);
        audioRef.current = audio;
        audio.onended = () => {
          if (audioUrlRef.current === url) {
            URL.revokeObjectURL(url);
            audioUrlRef.current = null;
          }
          audioRef.current = null;
          setSpeaking(false);
          setMood("idle");
        };
        audio.onerror = () => {
          setSpeaking(false);
          setMood("idle");
        };
        await audio.play();
      } catch {
        if (!ctrl.signal.aborted) {
          setSpeaking(false);
          setMood("idle");
        }
      }
    },
    [setMood, stopAudio],
  );

  const ask = useCallback(
    async (rawQuestion: string, proactive = false) => {
      const q = rawQuestion.trim();
      if (!q || busy) return;
      setError(null);
      setBusy(true);
      setMood("thinking");
      if (!proactive) {
        setMessages((prev) => [...prev, { role: "user", text: q }]);
        setInput("");
      }
      const w = walkerRef.current;
      try {
        const res = await fetch("/api/guide", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            place: placeId,
            question: q,
            language,
            x: w?.at.x ?? 0,
            y: w?.at.y ?? 0,
            z: w?.at.z ?? 0,
            yaw: w?.facing() ?? 0,
            previousInteractionId: proactive ? null : interactionRef.current,
            proactive,
          }),
        });
        const data = (await res.json()) as {
          reply?: string;
          interactionId?: string | null;
          actions?: GuideAction[];
          error?: string;
        };
        if (!res.ok || !data.reply) {
          throw new Error(data.error ?? `HTTP ${res.status}`);
        }
        if (!proactive && data.interactionId) interactionRef.current = data.interactionId;
        setMessages((prev) => [...prev, { role: "guide", text: data.reply!, actions: data.actions }]);
        if (proactive && !open) {
          setToast(data.reply);
        }
        if (voiceOn) {
          void speak(data.reply);
        } else {
          setMood("idle");
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not reach guide.");
        setMood("idle");
      } finally {
        setBusy(false);
      }
    },
    [busy, language, open, placeId, setMood, speak, voiceOn, walkerRef],
  );

  // Reset conversation when city changes
  useEffect(() => {
    interactionRef.current = null;
    setMessages([]);
    setToast(null);
    stopAudio();
  }, [placeId, stopAudio]);

  // Auto-scroll chat to newest message
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, busy]);

  // Cleanup audio on unmount
  useEffect(() => () => stopAudio(), [stopAudio]);

  // Optional proactive auto-commentary when moving > 140 m (45 s cooldown)
  useEffect(() => {
    if (!autoTour) return;
    const id = setInterval(() => {
      const w = walkerRef.current;
      if (!w || busy || speaking) return;
      const now = Date.now();
      const prev = lastProactivePos.current;
      if (prev && now - prev.at < 45_000) return;
      const dist = prev ? Math.hypot(w.at.x - prev.x, w.at.z - prev.z) : Infinity;
      if (dist > 140) {
        lastProactivePos.current = { x: w.at.x, z: w.at.z, at: now };
        void ask("Briefly describe the most interesting landmark or sight near me right now.", true);
      }
    }, 6000);
    return () => clearInterval(id);
  }, [ask, autoTour, busy, speaking, walkerRef]);

  const flyTo = (a: GuideAction) => {
    onFocusInput?.();
    const view = cityRef.current;
    if (!view) return;
    void view.fly({ id: a.id, name: a.name });
  };

  return (
    <>
      {/* Top-left floating Guide button (beside Leave / Public) */}
      <button
        type="button"
        onClick={() => {
          setOpen((o) => !o);
          setToast(null);
        }}
        onMouseDown={(e) => e.preventDefault()}
        aria-expanded={open}
        className={`flex min-h-11 items-center gap-2 rounded-lg px-3.5 text-[15px] font-medium shadow-lg transition-colors ${
          open ? "bg-[#f3c56b] text-black" : "glass hover:brightness-110"
        }`}
        title="Ask your AI travel guide companion (Nova)"
      >
        <span
          className={`size-2.5 rounded-full ${
            speaking
              ? "animate-pulse bg-[#ffcf40]"
              : busy
                ? "animate-pulse bg-[#b98cff]"
                : open
                  ? "bg-black"
                  : "bg-[#6ce5ff]"
          }`}
          aria-hidden
        />
        <span className="max-sm:hidden">Guide</span>
      </button>

      {/* Brief proactive bubble toast when panel is closed */}
      {!open && toast && (
        <div
          role="status"
          style={{
            position: "fixed",
            top: 124,
            left: 12,
            width: 340,
            maxWidth: "calc(100vw - 24px)",
            backgroundColor: "rgba(12, 18, 24, 0.94)",
            backdropFilter: "blur(14px)",
          }}
          className="z-40 rounded-xl border border-white/20 p-3 text-[14px] leading-snug text-white shadow-2xl"
        >
          <div className="mb-1 flex items-center justify-between gap-2 text-[12px] font-semibold text-[#7ce8ff]">
            <span>Nova · Guide</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-white/70 hover:text-white"
              aria-label="Dismiss guide note"
            >
              ×
            </button>
          </div>
          <p>{toast}</p>
        </div>
      )}

      {/* Main Guide Panel */}
      {open && (
        <section
          aria-label={`Travel Guide for ${placeName}`}
          style={{
            position: "fixed",
            top: 124,
            left: 12,
            width: 356,
            maxWidth: "calc(100vw - 24px)",
            maxHeight: "min(30rem, calc(100dvh - 18rem))",
            backgroundColor: "rgba(12, 18, 24, 0.94)",
            backdropFilter: "blur(14px)",
          }}
          className="ph-no-capture z-40 flex flex-col overflow-hidden rounded-xl border border-white/20 text-white shadow-2xl"
        >
          <header className="flex items-center justify-between gap-2 border-b border-white/12 px-3.5 py-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`size-2.5 shrink-0 rounded-full ${
                  speaking ? "animate-pulse bg-[#ffcf40]" : busy ? "animate-pulse bg-[#b98cff]" : "bg-[#6ce5ff]"
                }`}
              />
              <div className="min-w-0">
                <h2 className="truncate text-[14px] font-semibold leading-tight">Nova · {placeName}</h2>
                <p className="text-[11px] text-white/60 leading-tight">
                  {speaking ? "Speaking…" : busy ? "Thinking…" : "Gemini Travel Guide"}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  if (speaking) stopAudio();
                  setVoiceOn((v) => !v);
                }}
                aria-pressed={voiceOn}
                title={voiceOn ? "Voice narration ON" : "Voice narration OFF"}
                className={`rounded-md px-2 py-1 text-[12px] font-medium ${
                  voiceOn ? "bg-[#f3c56b] text-black" : "bg-white/10 text-white/75 hover:bg-white/20"
                }`}
              >
                {voiceOn ? "🔊" : "🔇"}
              </button>
              <button
                type="button"
                onClick={() => setAutoTour((a) => !a)}
                aria-pressed={autoTour}
                title="Automatically comment as you roam to new spots"
                className={`rounded-md px-2 py-1 text-[11px] font-medium ${
                  autoTour ? "bg-[#6ce5ff] text-black" : "bg-white/10 text-white/75 hover:bg-white/20"
                }`}
              >
                Auto
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onFocusInput?.();
                }}
                aria-label="Close guide"
                className="grid size-7 place-items-center rounded-md text-white/70 hover:bg-white/10 hover:text-white"
              >
                ×
              </button>
            </div>
          </header>

          <div ref={listRef} className="flex-1 space-y-2.5 overflow-y-auto px-3.5 py-3 text-[14px] leading-relaxed">
            {messages.length === 0 && (
              <div className="space-y-2">
                <p className="text-[13px] text-white/75">
                  Hi! I&apos;m Nova, floating right over your shoulder. Ask what you&apos;re looking at, hear stories about {placeName}, or tell me where to fly next.
                </p>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {QUICK_PROMPTS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => void ask(q)}
                      disabled={busy}
                      className="rounded-lg border border-white/15 bg-white/8 px-2.5 py-1.5 text-left text-[12px] font-medium hover:bg-white/16 disabled:opacity-50"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((m, i) => (
              <div
                key={i}
                className={
                  m.role === "user"
                    ? "ms-6 rounded-lg bg-[#f3c56b]/20 px-3 py-2 text-[13px] text-[#fff4d4]"
                    : "me-2 space-y-1.5 rounded-lg bg-white/8 px-3 py-2 text-[13.5px] text-white"
                }
              >
                <p>{m.text}</p>
                {m.role === "guide" && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => (speaking ? stopAudio() : void speak(m.text))}
                      className="rounded-md bg-white/10 px-2 py-0.5 text-[11px] font-medium text-[#7ce8ff] hover:bg-white/20"
                    >
                      {speaking ? "Stop" : "Play voice"}
                    </button>
                    {m.actions?.map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => flyTo(a)}
                        style={{ backgroundColor: "#f3c56b", color: "#111827" }}
                        className="rounded-md px-2.5 py-1 text-[11px] font-semibold hover:brightness-105"
                      >
                        Fly to {a.name} ({a.distanceM >= 1000 ? `${(a.distanceM / 1000).toFixed(1)} km` : `${a.distanceM} m`})
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}

            {busy && <p className="text-[12px] italic text-[#c299ff]">Nova is looking around…</p>}
            {error && <p className="rounded-md bg-red-500/20 px-2.5 py-1.5 text-[12px] text-red-200">{error}</p>}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void ask(input);
            }}
            className="flex gap-1.5 border-t border-white/12 p-2.5"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about a building, ride, or area…"
              className="min-h-9 min-w-0 flex-1 rounded-lg border border-white/20 bg-white/10 px-3 text-[13px] text-white placeholder:text-white/45 focus:border-[#7ce8ff] focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy || !input.trim()}
              className="min-h-9 shrink-0 rounded-lg bg-[#f3c56b] px-3 text-[13px] font-semibold text-black hover:brightness-105 disabled:opacity-50"
            >
              Ask
            </button>
          </form>
        </section>
      )}
    </>
  );
}
