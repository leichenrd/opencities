"use client";
import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CityView, DirectorControl, DroneShot, Landmark, Place, Time } from "opencities/engine";
import { createAmbience } from "@/lib/ambience";

/** Curated 8-stop Gothenburg Aerial Documentary Sequence (Afternoon → Sunset → Night). */
const GOTHENBURG_TOUR: DroneShot[] = [
  {
    id: "gotaplatsen",
    title: "Götaplatsen & Poseidon",
    subtitle: "Museum of Art, Konserthus & Stadsteater",
    at: [57.69718, 11.97959],
    distance: 235,
    rise: 0.32,
    facingStart: 122,
    facingEnd: 158,
    durationSec: 12,
    time: "afternoon",
    narration: "Welcome to Gothenburg. We open above Götaplatsen, where Carl Milles' bronze Poseidon greets the grand arches of the Museum of Art, flanked by the Concert Hall and City Theatre.",
  },
  {
    id: "stora-teatern",
    title: "Kungsportsavenyen & Stora Teatern",
    subtitle: "1859 Neo-Renaissance Theater & Canal Promenade",
    at: [57.7026, 11.9718],
    distance: 210,
    rise: 0.29,
    facingStart: 35,
    facingEnd: 78,
    durationSec: 11,
    time: "afternoon",
    narration: "Gliding down Kungsportsavenyen, we reach Stora Teatern—Gothenburg's beloved 1859 Neo-Renaissance stage overlooking the tree-lined canal.",
  },
  {
    id: "gustaf-adolf",
    title: "Gustaf Adolfs torg & Tyska kyrkan",
    subtitle: "Rådhuset, Börsen, Kronhuset & Christinae kyrka",
    at: [57.7072, 11.966],
    distance: 265,
    rise: 0.34,
    facingStart: 152,
    facingEnd: 205,
    durationSec: 12,
    time: "afternoon",
    narration: "In the historic heart of town, white Neoclassical Börsen stands beside the Town Hall and Asplund annex, while the Baroque spire of Tyska kyrkan rises above the canal.",
  },
  {
    id: "feskekorka",
    title: "Feskekörka",
    subtitle: "1874 Neo-Gothic Fish Market Hall",
    at: [57.70101, 11.9578],
    distance: 190,
    rise: 0.3,
    facingStart: 18,
    facingEnd: 68,
    durationSec: 10,
    time: "afternoon",
    narration: "Along Rosenlundskanalen sits Feskekörka—the famous Fish Church, instantly recognizable by its crisp white A-frame roof and red-framed Gothic dormers.",
  },
  {
    id: "drottningtorget",
    title: "Drottningtorget",
    subtitle: "Centralstation & Clarion Hotel Post at Golden Hour",
    at: [57.7086, 11.9742],
    distance: 270,
    rise: 0.31,
    facingStart: 145,
    facingEnd: 198,
    durationSec: 12,
    time: "sunset",
    narration: "As golden hour arrives, warm sunlight sweeps across Drottningtorget—pairing the 1858 yellow-brick Central Station with the monumental Old Post Office palace.",
  },
  {
    id: "hisingsbron",
    title: "Hisingsbron & Göta älv",
    subtitle: "55 m Vertical-Lift Pylons & Skansen Lejonet",
    at: [57.71383, 11.96923],
    distance: 340,
    rise: 0.25,
    facingStart: 255,
    facingEnd: 312,
    durationSec: 12,
    time: "sunset",
    narration: "Across the shimmering waters of Göta älv stand the four slender white lift pylons of Hisingsbron, with the hilltop fortress Skansen Lejonet guarding the eastern bank.",
  },
  {
    id: "karlatornet",
    title: "Karlatornet & Harbor Skyline",
    subtitle: "Scandinavia's Tallest Tower",
    at: [57.7082, 11.9395],
    distance: 520,
    rise: 0.24,
    facingStart: 245,
    facingEnd: 305,
    durationSec: 12,
    time: "sunset",
    narration: "Turning west toward Lindholmen, the sleek twisted silhouette of Karlatornet dominates the sunset horizon over Gothenburg's historic harbor.",
  },
  {
    id: "liseberg-night",
    title: "Liseberg Illuminated",
    subtitle: "AtmosFear, Helix, Balder, Valkyria & Wheel",
    at: [57.6952, 11.9924],
    distance: 460,
    rise: 0.32,
    facingStart: 190,
    facingEnd: 245,
    durationSec: 14,
    time: "night",
    narration: "We finish as night falls over Liseberg—where AtmosFear, Helix, Balder, Valkyria, and the glowing giant wheel light up Gothenburg's skyline.",
  },
];

type TourPlace = {
  id: string;
  name: string;
  country: string;
  center: [number, number];
  reach?: number;
  view?: Place["view"];
  landmarks?: Landmark[];
};

function buildCityTour(place: TourPlace): DroneShot[] {
  if (place.id === "se/gothenburg") return GOTHENBURG_TOUR;
  const stops: Landmark[] = place.landmarks ?? [];
  const startAt = place.view?.at ?? place.center;
  const reach = place.reach ?? 4000;
  const shots: DroneShot[] = [
    {
      id: "establishing",
      title: place.name,
      subtitle: place.country,
      at: startAt,
      distance: place.view?.distance ?? Math.min(1800, reach * 0.45),
      rise: place.view?.rise ?? 0.32,
      facingStart: (place.view?.facing ?? 0) - 25,
      facingEnd: (place.view?.facing ?? 0) + 25,
      durationSec: 11,
      time: "afternoon",
      narration: `Welcome to an aerial tour of ${place.name}.`,
    },
  ];
  const times: Time[] = ["afternoon", "afternoon", "sunset", "sunset", "night"];
  stops.slice(0, 5).forEach((s, i) => {
    shots.push({
      id: s.id,
      title: s.name,
      subtitle: place.name,
      at: startAt,
      distance: Math.min(900, Math.max(320, reach * 0.2)),
      rise: 0.29,
      facingStart: i * 55,
      facingEnd: i * 55 + 48,
      durationSec: 10,
      time: times[i % times.length],
      narration: `Passing ${s.name} in ${place.name}.`,
    });
  });
  return shots;
}

export function CinemaTour({
  city,
  place,
  previousTime,
  onTime,
  onExit,
}: {
  city: RefObject<CityView | null>;
  place: TourPlace;
  previousTime: Time;
  onTime: (t: Time) => void;
  onExit: () => void;
}) {
  const shots = useMemo(() => buildCityTour(place), [place]);
  const [idx, setIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [voiceOn, setVoiceOn] = useState(true);
  const [ambienceOn, setAmbienceOn] = useState(true);
  const [progress, setProgress] = useState(0);

  const ctrlRef = useRef<DirectorControl | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlRef = useRef<string | null>(null);
  const speakAbortRef = useRef<AbortController | null>(null);
  const ambienceRef = useRef<ReturnType<typeof createAmbience> | null>(null);
  const voiceRef = useRef(voiceOn);
  const timeRef = useRef(onTime);
  const prevTimeRef = useRef(previousTime);
  const exitRef = useRef(onExit);
  voiceRef.current = voiceOn;
  timeRef.current = onTime;
  exitRef.current = onExit;

  const stopVoice = useCallback(() => {
    speakAbortRef.current?.abort();
    speakAbortRef.current = null;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = "";
      audioRef.current = null;
    }
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    }
    ambienceRef.current?.setDucked(false);
  }, []);

  const speakShot = useCallback(
    async (text: string) => {
      stopVoice();
      if (!voiceRef.current || !text.trim()) return;
      const ac = new AbortController();
      speakAbortRef.current = ac;
      try {
        const res = await fetch("/api/guide/speak", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text }),
          signal: ac.signal,
        });
        if (!res.ok || ac.signal.aborted) return;
        const blob = await res.blob();
        if (ac.signal.aborted) return;
        const url = URL.createObjectURL(blob);
        urlRef.current = url;
        const audio = new Audio(url);
        audioRef.current = audio;
        ambienceRef.current?.setDucked(true);
        audio.onended = () => stopVoice();
        audio.onerror = () => stopVoice();
        await audio.play().catch(() => stopVoice());
      } catch {
        if (!ac.signal.aborted) ambienceRef.current?.setDucked(false);
      }
    },
    [stopVoice],
  );

  useEffect(() => {
    const view = city.current;
    if (!view) return;
    const amb = createAmbience();
    ambienceRef.current = amb;
    amb.start();

    const ctrl = view.direct(shots, {
      onShot: (i, shot) => {
        setIdx(i);
        setProgress(0);
        if (shot.time) timeRef.current(shot.time);
        void speakShot(shot.narration);
      },
      onDone: () => {
        exitRef.current();
      },
    });
    ctrlRef.current = ctrl;

    const timer = setInterval(() => {
      if (ctrlRef.current) setProgress(ctrlRef.current.progress());
      const curTime = shots[ctrlRef.current?.index() ?? 0]?.time;
      amb.update(city.current?.altitude() ?? 220, curTime === "night");
    }, 150);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        exitRef.current();
      } else if (e.key === " ") {
        e.preventDefault();
        setPaused((p) => {
          ctrlRef.current?.pause(!p);
          return !p;
        });
      } else if (e.key === "ArrowRight") {
        ctrlRef.current?.jump(Math.min(shots.length - 1, (ctrlRef.current?.index() ?? 0) + 1));
      } else if (e.key === "ArrowLeft") {
        ctrlRef.current?.jump(Math.max(0, (ctrlRef.current?.index() ?? 0) - 1));
      }
    };
    addEventListener("keydown", onKey);

    return () => {
      clearInterval(timer);
      removeEventListener("keydown", onKey);
      stopVoice();
      amb.stop();
      ambienceRef.current = null;
      ctrlRef.current?.stop();
      ctrlRef.current = null;
      timeRef.current(prevTimeRef.current);
    };
  }, [city, shots, speakShot, stopVoice]);

  useEffect(() => {
    ambienceRef.current?.setMuted(!ambienceOn);
  }, [ambienceOn]);

  useEffect(() => {
    if (!voiceOn) stopVoice();
  }, [voiceOn, stopVoice]);

  const togglePause = () => {
    const next = !paused;
    setPaused(next);
    ctrlRef.current?.pause(next);
    if (audioRef.current) {
      if (next) audioRef.current.pause();
      else void audioRef.current.play().catch(() => {});
    }
  };

  const jump = (to: number) => {
    const clamped = Math.max(0, Math.min(shots.length - 1, to));
    ctrlRef.current?.jump(clamped);
  };

  const shot = shots[idx] ?? shots[0];
  const chapter = `${String(idx + 1).padStart(2, "0")} / ${String(shots.length).padStart(2, "0")}`;

  return (
    <div
      className="pointer-events-none fixed inset-0 flex flex-col justify-between"
      style={{ zIndex: 60 }}
      role="dialog"
      aria-label="Cinema Tour"
    >
      {/* Top 2.39:1 solid widescreen letterbox bar */}
      <div
        className="flex items-center justify-between px-6"
        style={{ backgroundColor: "#000000", height: "9dvh", minHeight: 50, color: "rgba(255,255,255,0.8)" }}
      >
        <span className="text-xs font-medium tracking-[0.26em] uppercase">{place.name} · Aerial Film</span>
        <span className="text-xs font-medium tracking-[0.2em]" style={{ color: "#f3c56b" }}>{chapter}</span>
      </div>

      {/* Bottom 2.39:1 solid widescreen letterbox bar with editorial title card & controls */}
      <div
        className="pointer-events-auto relative flex items-center justify-between gap-4 px-6 text-white max-sm:px-3"
        style={{ backgroundColor: "#000000", height: "11dvh", minHeight: 74 }}
      >
        {/* Progress bar along top edge of lower letterbox */}
        <div className="absolute inset-x-0 top-0" style={{ height: 2, backgroundColor: "rgba(255,255,255,0.14)" }}>
          <div
            className="h-full transition-[width] duration-150"
            style={{ backgroundColor: "#f3c56b", width: `${((idx + progress) / shots.length) * 100}%` }}
          />
        </div>

        {/* Lower-third editorial title card */}
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-xl font-semibold tracking-tight text-white max-sm:text-base">{shot.title}</h2>
          <p className="truncate text-xs tracking-wide text-white/65 max-sm:hidden">{shot.subtitle}</p>
        </div>

        {/* Shot dots */}
        <div className="hidden items-center gap-1.5 md:flex">
          {shots.map((s, i) => (
            <button
              key={s.id}
              onClick={() => jump(i)}
              aria-label={`Jump to ${s.title}`}
              className="h-1.5 rounded-full transition-all"
              style={{
                width: i === idx ? 20 : 6,
                backgroundColor: i === idx ? "#f3c56b" : i < idx ? "rgba(243,197,107,0.45)" : "rgba(255,255,255,0.25)",
              }}
            />
          ))}
        </div>

        {/* Sleek transport & audio controls */}
        <div className="flex shrink-0 items-center gap-1.5">
          <button onClick={() => jump(idx - 1)} disabled={idx === 0} aria-label="Previous shot" className="grid size-9 place-items-center rounded-full border border-white/15 text-white hover:bg-white/10 disabled:opacity-35">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M15.4 6 9.4 12l6 6 1.4-1.4L12.2 12l4.6-4.6z" /></svg>
          </button>
          <button onClick={togglePause} aria-label={paused ? "Resume tour" : "Pause tour"} className="grid size-9 place-items-center rounded-full bg-[#f3c56b] text-black hover:brightness-110">
            {paused ? (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
            ) : (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M7 5h4v14H7zm6 0h4v14h-4z" /></svg>
            )}
          </button>
          <button onClick={() => jump(idx + 1)} disabled={idx === shots.length - 1} aria-label="Next shot" className="grid size-9 place-items-center rounded-full border border-white/15 text-white hover:bg-white/10 disabled:opacity-35">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M8.6 18 14.6 12 8.6 6 7.2 7.4 11.8 12l-4.6 4.6z" /></svg>
          </button>
          <button onClick={() => setVoiceOn((v) => !v)} aria-label="Toggle narration voice" title={voiceOn ? "Voiceover on" : "Voiceover off"} className={`grid size-9 place-items-center rounded-full border ${voiceOn ? "border-[#f3c56b]/70 text-[#f3c56b]" : "border-white/15 text-white/50"} hover:bg-white/10`}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3ZM19 10v2a7 7 0 0 1-14 0v-2M12 19v3" /></svg>
          </button>
          <button onClick={() => setAmbienceOn((a) => !a)} aria-label="Toggle ambient sound" title={ambienceOn ? "Ambience on" : "Ambience off"} className={`grid size-9 place-items-center rounded-full border ${ambienceOn ? "border-[#f3c56b]/70 text-[#f3c56b]" : "border-white/15 text-white/50"} hover:bg-white/10`}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M11 5 6 9H2v6h4l5 4V5z" />{ambienceOn ? <path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a9 9 0 0 1 0 14" /> : <path d="m22 9-6 6m0-6 6 6" />}</svg>
          </button>
          <button onClick={onExit} aria-label="Exit Cinema Tour" title="Exit Cinema Tour (Esc)" className="ml-1 grid size-9 place-items-center rounded-full border border-white/20 text-white hover:bg-white/15">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>
      </div>
    </div>
  );
}
