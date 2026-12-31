import { project } from "../builder/geo.mjs";
import type { Time } from "./light.ts";

export type DroneShot = {
  id: string;
  title: string;
  subtitle: string;
  at: [lat: number, lon: number];
  distance: number;
  rise: number;
  facingStart: number;
  facingEnd: number;
  durationSec: number;
  time?: Time;
  narration: string;
};

export type DirectorPose = { x: number; z: number; distance: number; rise: number; angle: number };

export type DirectorControl = {
  pause: (on: boolean) => void;
  jump: (index: number) => void;
  stop: () => void;
  index: () => number;
  progress: () => number;
};

const quintic = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const lerpAngle = (a: number, b: number, t: number) => {
  const diff = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + diff * t;
};

/** Smooth spline drone camera director sequencing DroneShot waypoints. */
export function createDirector(
  center: [number, number],
  shots: DroneShot[],
  onShot: (index: number, shot: DroneShot) => void,
  onDone: () => void,
) {
  const p = project(center);
  const points = shots.map((s) => {
    const [e, n] = p.to({ lat: s.at[0], lon: s.at[1] });
    return {
      shot: s,
      x: e / 2,
      z: -n / 2,
      a0: (-s.facingStart * Math.PI) / 180,
      a1: (-s.facingEnd * Math.PI) / 180,
    };
  });

  let idx = 0;
  let elapsed = 0;
  let cutIn = true;
  let paused = false;
  let stopped = false;

  const fire = (i: number) => {
    if (stopped || !shots[i]) return;
    onShot(i, shots[i]);
  };
  fire(0);

  const poseAt = (i: number, u: number): DirectorPose => {
    const cur = points[i];
    const prev = points[Math.max(0, i - 1)];
    // Auto-advance glides smoothly from the previous stop; manual Next/Prev cuts cleanly to the shot.
    const travelEnd = cutIn || i === 0 ? 0.001 : 0.28;
    const tr = quintic(Math.min(1, u / travelEnd));
    const orbit = Math.max(0, Math.min(1, (u - travelEnd) / (1 - travelEnd)));
    const easedOrbit = orbit * 0.7 + quintic(orbit) * 0.3;

    const x = prev.x + (cur.x - prev.x) * tr;
    const z = prev.z + (cur.z - prev.z) * tr;
    const distBase = prev.shot.distance + (cur.shot.distance - prev.shot.distance) * tr;
    const arc = cutIn || i === 0 ? 0 : Math.sin(tr * Math.PI) * Math.max(prev.shot.distance, cur.shot.distance) * 0.26;
    const rise = prev.shot.rise + (cur.shot.rise - prev.shot.rise) * tr;
    const angle = lerpAngle(lerpAngle(prev.a1, cur.a0, tr), cur.a1, easedOrbit);
    return { x, z, distance: distBase + arc, rise, angle };
  };

  return {
    step(dt: number): DirectorPose | null {
      if (stopped || !points.length) return null;
      if (!paused) elapsed += dt;
      const dur = Math.max(2, points[idx].shot.durationSec);
      if (elapsed >= dur) {
        if (idx + 1 < points.length) {
          idx++;
          elapsed = 0;
          cutIn = false;
          fire(idx);
        } else {
          stopped = true;
          onDone();
          return null;
        }
      }
      return poseAt(idx, Math.min(1, elapsed / Math.max(2, points[idx].shot.durationSec)));
    },
    pause(on: boolean) {
      paused = on;
    },
    jump(next: number) {
      if (stopped || !points.length) return;
      idx = Math.max(0, Math.min(points.length - 1, next));
      elapsed = 0;
      cutIn = true;
      fire(idx);
    },
    stop() {
      stopped = true;
    },
    index: () => idx,
    progress: () => Math.min(1, elapsed / Math.max(2, points[idx]?.shot.durationSec ?? 1)),
  };
}
