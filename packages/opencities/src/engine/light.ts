import * as THREE from "three";
import { LIGHT, SUN } from "./shaders.ts";

export type Time = "sunrise" | "noon" | "afternoon" | "sunset" | "night";
type Spot = readonly [east: number, up: number, south: number];
type Hour = {
  sky: string; mid: string; horizon: string; storm: string;
  /** Where the light comes from, which sets every shadow. Never very low, or shadows would cross the whole city. */
  sun: Spot;
  /** Where the sun or moon hangs in the sky, which can be lower than the light. */
  disc: Spot;
  /** The light's color, and how much of the sky's own light is left. */
  beam: Spot; shade: Spot;
  /** Tints the ground, whose photos were taken at midday. */
  ground: Spot;
  glare: Spot;
  /** How dark shadows are, and how many lights are on. */
  dark: number; night: number;
};

/** Every place starts in the afternoon. */
export const HOURS: Record<Time, Hour> = {
  sunrise: { sky: "#5c84b8", mid: "#dfaeb7", horizon: "#f8cca0", storm: "#8f929d", sun: [0.8, 0.42, 0.28], disc: [0.9, 0.1, 0.32], beam: [1.06, 0.77, 0.50], shade: [0.82, 0.80, 0.94], ground: [0.92, 0.82, 0.78], glare: [1.12, 0.76, 0.44], dark: 0.32, night: 0.12 },
  noon: { sky: "#2f78c0", mid: "#8fc0e2", horizon: "#dbe8ef", storm: "#aab2ba", sun: [-0.12, 0.92, 0.42], disc: [-0.12, 0.92, 0.42], beam: [1.0, 0.97, 0.9], shade: [1.02, 1.03, 1.05], ground: [1.06, 1.06, 1.06], glare: [1.0, 0.97, 0.88], dark: 0.4, night: 0 },
  afternoon: { sky: LIGHT.sky, mid: LIGHT.mid, horizon: LIGHT.horizon, storm: LIGHT.storm, sun: SUN, disc: [-0.62, 0.3, 0.5], beam: [1.02, 0.91, 0.76], shade: [1, 1, 1], ground: [1, 1, 1], glare: [1.05, 0.86, 0.6], dark: 0.36, night: 0 },
  sunset: { sky: "#2e4678", mid: "#c7818f", horizon: "#f69e5c", storm: "#7a7480", sun: [-0.84, 0.4, 0.24], disc: [-0.94, 0.07, 0.27], beam: [1.1, 0.58, 0.30], shade: [0.68, 0.62, 0.78], ground: [0.86, 0.68, 0.62], glare: [1.2, 0.62, 0.26], dark: 0.34, night: 0.22 },
  night: { sky: "#050a17", mid: "#0c1630", horizon: "#1d2943", storm: "#151a26", sun: [-0.5, 0.7, 0.5], disc: [-0.62, 0.42, 0.5], beam: [0.13, 0.17, 0.27], shade: [0.2, 0.25, 0.4], ground: [0.17, 0.21, 0.32], glare: [0.3, 0.37, 0.5], dark: 0.25, night: 1 },
};

const at = (v: Spot) => new THREE.Vector3(...v), color = (c: string) => new THREE.Color(c);

/** One city's light. Every material shares these uniforms, so a new time of day reaches all of them at once. */
export function buildLight() {
  const start = HOURS.afternoon;
  const uniforms = {
    uSky: { value: color(start.sky) }, uMid: { value: color(start.mid) }, uHorizon: { value: color(start.horizon) },
    uSun: { value: at(start.sun).normalize() }, uDisc: { value: at(start.disc).normalize() },
    uBeam: { value: at(start.beam) }, uShade: { value: at(start.shade) }, uGround: { value: at(start.ground) }, uGlare: { value: at(start.glare) },
    uDark: { value: start.dark }, uNight: { value: start.night },
    uTime: { value: 0 }, uCinema: { value: 1 },
  };
  const clear = color(start.horizon), stormy = color(start.storm), beam = at(start.beam), glare = at(start.glare);
  let hour = start, turned = true, up = 1, dark = start.dark, cinemaGoal = 1;
  return {
    uniforms,
    set(time: Time) { if (HOURS[time] === hour) return; hour = HOURS[time]; turned = false; },
    setCinema(on: boolean) { cinemaGoal = on ? 1 : 0; },
    /** Moves the light a step toward the chosen time. `turn` runs once, when the light has moved to its new place. */
    settle(step: number, storm: number, turn: () => void) {
      const u = uniforms;
      // The sun fades out, moves while nobody can see it, and fades back in, so shadows never jump.
      if (!turned) {
        up = Math.max(0, up - step);
        if (up <= 0) { u.uSun.value.set(...hour.sun).normalize(); u.uDisc.value.set(...hour.disc).normalize(); beam.set(...hour.beam); glare.set(...hour.glare); dark = hour.dark; turned = true; turn(); }
      }
      if (turned) up = Math.min(1, up + step);
      u.uBeam.value.copy(beam).multiplyScalar(up); u.uGlare.value.copy(glare).multiplyScalar(up); u.uDark.value = dark * up;
      u.uSky.value.lerp(color(hour.sky), step); u.uMid.value.lerp(color(hour.mid), step);
      clear.lerp(color(hour.horizon), step); stormy.lerp(color(hour.storm), step);
      u.uHorizon.value.copy(clear).lerp(stormy, storm);
      u.uShade.value.lerp(at(hour.shade), step); u.uGround.value.lerp(at(hour.ground), step);
      u.uNight.value += (hour.night - u.uNight.value) * step;
      u.uCinema.value += (cinemaGoal - u.uCinema.value) * step;
    },
  };
}
