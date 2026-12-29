import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { GoogleGenAI } from "@google/genai";
import { LANGUAGES } from "@/lib/language";

export const maxDuration = 30;

type PlaceJson = {
  id: string;
  name: string;
  country: string;
  center: [number, number];
  reach: number;
  kind?: string;
  landmarks?: { id: string; name: string }[];
};
type FactEntry = { name?: string; height?: number; floors?: number; use?: string; wikidata?: string };
type ModelEntry = { id?: string; name?: string; corners?: number[] };
type ShopEntry = { id: string; name: string; kind: string; at: [number, number] };
type Poi = { id: string; name: string; lat: number; lon: number; height?: number; use?: string; isLandmark?: boolean };
type PlaceIndex = {
  place: PlaceJson;
  pois: Poi[];
  shops: ShopEntry[];
  byId: Map<string, Poi>;
};

const cache = new Map<string, PlaceIndex>();
const METERS = 111320;
type SceneShape = { buildings?: [string, number, ...number[]][]; parts?: unknown[][]; models?: ModelEntry[] };
const readJson = async <T>(rel: string) =>
  JSON.parse(await readFile(join(process.cwd(), "public/places", rel), "utf8")) as T;

async function getPlaceIndex(placeId: string): Promise<PlaceIndex> {
  const hit = cache.get(placeId);
  if (hit) return hit;

  const [place, facts, scene, street] = await Promise.all([
    readJson<PlaceJson>(`${placeId}/place.json`),
    readJson<Record<string, FactEntry>>(`${placeId}/facts.json`).catch(() => ({} as Record<string, FactEntry>)),
    readJson<SceneShape>(`${placeId}/scene.json`).catch(() => ({} as SceneShape)),
    readJson<{ shops?: ShopEntry[] }>(`${placeId}/street.json`).catch(() => ({ shops: [] })),
  ]);

  const [lat0, lon0] = place.center;
  const kx = METERS * Math.cos((lat0 * Math.PI) / 180);
  const toLL = (xHalf: number, yHalf: number): [number, number] => [
    lat0 + yHalf / (2 * METERS),
    lon0 + xHalf / (2 * kx),
  ];

  const landmarkIds = new Set((place.landmarks ?? []).map((l) => l.id));
  const pois: Poi[] = [];
  const byId = new Map<string, Poi>();

  const register = (poi: Poi) => {
    const prev = byId.get(poi.id);
    if (prev) {
      if (!prev.height && poi.height) prev.height = poi.height;
      if (poi.isLandmark) prev.isLandmark = true;
      return;
    }
    byId.set(poi.id, poi);
    pois.push(poi);
  };

  for (const b of scene.buildings ?? []) {
    const id = b[0];
    const f = facts[id];
    const lm = place.landmarks?.find((l) => l.id === id);
    const name = lm?.name ?? f?.name;
    if (!name || b.length < 4) continue;
    const [lat, lon] = toLL(b[2], b[3]);
    register({
      id,
      name,
      lat,
      lon,
      height: f?.height ?? Math.round((b[1] / 2) * 10) / 10,
      use: f?.use,
      isLandmark: landmarkIds.has(id),
    });
  }

  for (const p of scene.parts ?? []) {
    const id = p[9] as string;
    const f = facts[id];
    const lm = place.landmarks?.find((l) => l.id === id);
    const name = lm?.name ?? f?.name;
    if (!name || p.length < 12) continue;
    const [lat, lon] = toLL(p[10] as number, p[11] as number);
    register({
      id,
      name,
      lat,
      lon,
      height: f?.height ?? Math.round(((p[0] as number) / 2) * 10) / 10,
      use: f?.use,
      isLandmark: landmarkIds.has(id),
    });
  }

  // Include custom contributed 3D models (like Liseberg rides, Scandinavium, etc.)
  for (const m of scene.models ?? []) {
    if (!m.id || !m.name || !m.corners || m.corners.length < 3) continue;
    const lat = lat0 + m.corners[2] / (10 * METERS);
    const lon = lon0 + m.corners[0] / (10 * kx);
    const pretty = m.name
      .replace(/^liseberg-/, "Liseberg ")
      .replace(/-/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase());
    register({
      id: m.id,
      name: facts[m.id]?.name ?? pretty,
      lat,
      lon,
      isLandmark: landmarkIds.has(m.id),
    });
  }

  const idx: PlaceIndex = {
    place,
    pois,
    shops: street.shops ?? [],
    byId,
  };
  cache.set(placeId, idx);
  return idx;
}

function compassDir(deg: number) {
  const dirs = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];
  return dirs[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

function relativeSide(bearingDeg: number, facingDeg: number) {
  let diff = ((bearingDeg - facingDeg + 540) % 360) - 180;
  if (Math.abs(diff) < 28) return "straight ahead";
  if (Math.abs(diff) > 152) return "behind you";
  if (diff > 0 && diff <= 110) return "to your right";
  if (diff < 0 && diff >= -110) return "to your left";
  return diff > 0 ? "back-right" : "back-left";
}

function extractJson(raw: string): { reply: string; flyIds: string[] } {
  const trimmed = raw.trim();
  const match = trimmed.match(/\{[\s\S]*\}/);
  if (match) {
    try {
      const parsed = JSON.parse(match[0]) as { reply?: unknown; flyIds?: unknown };
      if (typeof parsed.reply === "string" && parsed.reply.trim()) {
        const ids = Array.isArray(parsed.flyIds)
          ? parsed.flyIds.filter((x): x is string => typeof x === "string")
          : [];
        return { reply: parsed.reply.trim(), flyIds: ids };
      }
    } catch {
      // fall through to plain text
    }
  }
  return { reply: trimmed, flyIds: [] };
}

export async function POST(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    return Response.json({ error: "GEMINI_API_KEY is not configured on the server." }, { status: 503 });
  }

  let body: {
    place?: string;
    question?: string;
    language?: string;
    x?: number;
    y?: number;
    z?: number;
    yaw?: number;
    previousInteractionId?: string | null;
    proactive?: boolean;
  };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const placeId = String(body.place ?? "");
  const question = String(body.question ?? "").trim().slice(0, 600);
  const language = String(body.language ?? "en");
  if (!/^[a-z]{2}\/[a-z\d-]{1,60}$/.test(placeId) || !question) {
    return Response.json({ error: "Missing place or question" }, { status: 400 });
  }

  const langLabel = language in LANGUAGES ? LANGUAGES[language as keyof typeof LANGUAGES] : "English";

  let idx: PlaceIndex;
  try {
    idx = await getPlaceIndex(placeId);
  } catch {
    return Response.json({ error: "Unknown place" }, { status: 404 });
  }

  // Convert viewer's local scene coords (meters: x=east, z=south, yaw=0 north grows CCW toward west)
  const [lat0, lon0] = idx.place.center;
  const kx = METERS * Math.cos((lat0 * Math.PI) / 180);
  const px = Number.isFinite(body.x) ? Number(body.x) : 0;
  const py = Number.isFinite(body.y) ? Number(body.y) : 0;
  const pz = Number.isFinite(body.z) ? Number(body.z) : 0;
  const yaw = Number.isFinite(body.yaw) ? Number(body.yaw) : 0;
  const curLat = lat0 - pz / METERS;
  const curLon = lon0 + px / kx;
  const facingDeg = (((-yaw * 180) / Math.PI) % 360 + 360) % 360;

  const distBearing = (lat: number, lon: number) => {
    const dx = (lon - curLon) * kx;
    const dy = (lat - curLat) * METERS;
    const distM = Math.hypot(dx, dy);
    const bearingDeg = ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
    return { distM, bearingDeg };
  };

  const nearbyPois = idx.pois
    .map((p) => ({ ...p, ...distBearing(p.lat, p.lon) }))
    .sort((a, b) => a.distM - b.distM)
    .slice(0, 12);

  const nearbyShops = idx.shops
    .map((s) => ({ ...s, ...distBearing(s.at[0], s.at[1]) }))
    .sort((a, b) => a.distM - b.distM)
    .slice(0, 6);

  const tourList = (idx.place.landmarks ?? []).map((l) => {
    const p = idx.byId.get(l.id);
    if (!p) return `- ${l.name} [id:${l.id}]`;
    const { distM, bearingDeg } = distBearing(p.lat, p.lon);
    return `- ${l.name} [id:${l.id}] (${Math.round(distM)} m ${compassDir(bearingDeg)}, ${relativeSide(bearingDeg, facingDeg)})`;
  });

  const nearLines = nearbyPois.map((p) => {
    const h = p.height ? `, ~${p.height} m tall` : "";
    const u = p.use ? `, ${p.use}` : "";
    return `- ${p.name} [id:${p.id}] (${Math.round(p.distM)} m ${compassDir(p.bearingDeg)}, ${relativeSide(p.bearingDeg, facingDeg)}${h}${u})`;
  });

  const shopLines = nearbyShops.map(
    (s) => `- ${s.name} (${s.kind}, ${Math.round(s.distM)} m ${compassDir(s.bearingDeg)})`,
  );

  const systemInstruction = [
    `You are Nova, a warm, witty, concise floating 3D travel guide companion hovering beside a traveller exploring ${idx.place.name}, ${idx.place.country} in OpenCities.`,
    `Always reply in ${langLabel}.`,
    `Style rules:`,
    `- Speak naturally like a great human tour guide walking right beside them — warm, vivid, accurate, and short (2 to 4 crisp sentences, ~50–95 words max, so it sounds great read aloud by TTS!).`,
    `- Refer naturally to what's straight ahead, to their left/right, or nearby using the real coordinates and distances below. Never read raw IDs, brackets, markdown symbols, asterisks, or bullet lists aloud.`,
    `- Never invent exact years/heights unless you are confident they are true; if uncertain, keep it accurate and general.`,
    body.proactive ? `- This is a brief unprompted passing commentary: keep it to 1–2 engaging sentences about the closest interesting place.` : ``,
    `Output strictly as valid JSON with two keys: {"reply":"<spoken natural text>","flyIds":["<up to 2 relevant landmark/building ids from the lists below>"]}. No markdown fences.`,
    ``,
    `Traveller status right now:`,
    `- City: ${idx.place.name}, ${idx.place.country}`,
    `- Coordinates: ${curLat.toFixed(5)}, ${curLon.toFixed(5)} (altitude ~${Math.round(py)} m)`,
    `- Facing: ${compassDir(facingDeg)} (${Math.round(facingDeg)}°)`,
    ``,
    `Nearest named buildings, landmarks & rides:`,
    ...nearLines,
    ``,
    `City's 5 featured tour landmarks:`,
    ...tourList,
    ...(shopLines.length ? [``, `Nearby cafes/shops:`, ...shopLines] : []),
  ].filter(Boolean).join("\n");

  try {
    const ai = new GoogleGenAI({ apiKey: key });
    const interaction = await ai.interactions.create({
      model: "gemini-4-hydrogen",
      system_instruction: systemInstruction,
      input: question,
      ...(body.previousInteractionId ? { previous_interaction_id: body.previousInteractionId } : {}),
    });

    const raw = interaction.output_text ?? "";
    const parsed = extractJson(raw);

    const actions = parsed.flyIds
      .map((id) => idx.byId.get(id))
      .filter((p): p is Poi => Boolean(p))
      .slice(0, 2)
      .map((p) => ({
        id: p.id,
        name: p.name,
        distanceM: Math.round(distBearing(p.lat, p.lon).distM),
      }));

    return Response.json({
      reply: parsed.reply,
      interactionId: interaction.id ?? null,
      actions,
      nearest: nearbyPois[0]
        ? { id: nearbyPois[0].id, name: nearbyPois[0].name, distanceM: Math.round(nearbyPois[0].distM) }
        : null,
    });
  } catch (err) {
    console.error("Guide Gemini error:", err);
    return Response.json(
      { error: err instanceof Error ? err.message : "Gemini request failed" },
      { status: 502 },
    );
  }
}
