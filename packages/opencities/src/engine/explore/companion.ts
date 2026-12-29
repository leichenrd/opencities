import * as THREE from "three";

export type CompanionMood = "idle" | "thinking" | "speaking";

/** A small floating glowing compass-orb guide that hovers beside the traveller. */
export function companionOf(scene: THREE.Scene) {
  const group = new THREE.Group();
  group.name = "opencities-guide-companion";

  // Glowing inner core orb
  const coreGeo = new THREE.SphereGeometry(0.16, 20, 14);
  const coreMat = new THREE.MeshBasicMaterial({ color: 0x7ce8ff });
  const core = new THREE.Mesh(coreGeo, coreMat);
  core.renderOrder = 22;
  group.add(core);

  // Soft outer translucent halo
  const haloGeo = new THREE.SphereGeometry(0.28, 18, 12);
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0x52d6ff,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const halo = new THREE.Mesh(haloGeo, haloMat);
  halo.renderOrder = 21;
  group.add(halo);

  // Outer brass/gold orbiting gimbal ring
  const ring1Geo = new THREE.TorusGeometry(0.24, 0.018, 8, 32);
  const ring1Mat = new THREE.MeshBasicMaterial({ color: 0xf3c56b });
  const ring1 = new THREE.Mesh(ring1Geo, ring1Mat);
  ring1.renderOrder = 22;
  group.add(ring1);

  // Inner tilted counter-rotating ring
  const ring2Geo = new THREE.TorusGeometry(0.20, 0.012, 8, 28);
  const ring2Mat = new THREE.MeshBasicMaterial({ color: 0xb7f2ff, transparent: true, opacity: 0.85 });
  const ring2 = new THREE.Mesh(ring2Geo, ring2Mat);
  ring2.renderOrder = 22;
  group.add(ring2);

  // Small orbiting spark dot
  const sparkGeo = new THREE.SphereGeometry(0.032, 8, 6);
  const sparkMat = new THREE.MeshBasicMaterial({ color: 0xfff3c4 });
  const spark = new THREE.Mesh(sparkGeo, sparkMat);
  spark.renderOrder = 23;
  group.add(spark);

  // Point light adds subtle warm/cool glow onto nearby avatar/ground at night
  const glow = new THREE.PointLight(0x7ce8ff, 1.4, 6, 2);
  group.add(glow);

  // Start hidden until placed on first step
  group.visible = false;
  scene.add(group);

  const pos = new THREE.Vector3();
  const goal = new THREE.Vector3();
  let placed = false;
  let clock = 0;
  let mood: CompanionMood = "idle";
  let shown = true;

  const palette: Record<CompanionMood, { core: number; halo: number; ring: number; speed: number }> = {
    idle: { core: 0x7ce8ff, halo: 0x45c8f5, ring: 0xf3c56b, speed: 1.0 },
    thinking: { core: 0xc299ff, halo: 0x9b6dff, ring: 0xe3d6ff, speed: 3.4 },
    speaking: { core: 0xffe48c, halo: 0xffb946, ring: 0xfff4cf, speed: 2.2 },
  };
  const targetCore = new THREE.Color(palette.idle.core);
  const targetHalo = new THREE.Color(palette.idle.halo);
  const targetRing = new THREE.Color(palette.idle.ring);

  return {
    group,
    setMood(next: CompanionMood) {
      mood = next;
      targetCore.setHex(palette[next].core);
      targetHalo.setHex(palette[next].halo);
      targetRing.setHex(palette[next].ring);
    },
    setVisible(on: boolean) {
      shown = on;
      if (!on) group.visible = false;
    },
    step(dt: number, anchor: THREE.Vector3, yaw: number, driving: boolean, hide = false) {
      if (!shown || hide) {
        group.visible = false;
        return;
      }
      group.visible = true;
      const p = palette[mood];
      clock += dt * p.speed;

      // Hover gracefully over the traveller's right shoulder
      const rightX = Math.cos(yaw);
      const rightZ = -Math.sin(yaw);
      const backX = Math.sin(yaw);
      const backZ = Math.cos(yaw);
      const sideOff = driving ? 1.45 : 0.88;
      const heightOff = (driving ? 2.15 : 2.08) + Math.sin(clock * 1.9) * 0.14;
      goal.set(
        anchor.x + rightX * sideOff - backX * 0.18,
        anchor.y + heightOff,
        anchor.z + rightZ * sideOff - backZ * 0.18,
      );

      if (!placed) {
        pos.copy(goal);
        placed = true;
      } else {
        pos.lerp(goal, Math.min(1, dt * 6.5));
      }
      group.position.copy(pos);

      // Smoothly tint mood colors
      const tintRate = Math.min(1, dt * 6);
      coreMat.color.lerp(targetCore, tintRate);
      haloMat.color.lerp(targetHalo, tintRate);
      ring1Mat.color.lerp(targetRing, tintRate);
      glow.color.copy(coreMat.color);

      // Subtle breathing pulse
      const pulse = mood === "speaking" ? 1 + Math.sin(clock * 6.5) * 0.18 : mood === "thinking" ? 1 + Math.sin(clock * 4.5) * 0.12 : 1 + Math.sin(clock * 1.7) * 0.05;
      core.scale.setScalar(pulse);
      halo.scale.setScalar(pulse * (mood === "idle" ? 1.0 : 1.25));
      haloMat.opacity = mood === "idle" ? 0.22 : mood === "thinking" ? 0.34 : 0.38;
      glow.intensity = mood === "idle" ? 1.2 : 2.6;

      // Gimbal rings & orbiting spark
      ring1.rotation.set(Math.sin(clock * 0.7) * 0.45 + 0.5, clock * 0.9, 0);
      ring2.rotation.set(clock * 1.1, -clock * 0.8, 0.7);
      spark.position.set(Math.cos(clock * 2.1) * 0.31, Math.sin(clock * 1.4) * 0.12, Math.sin(clock * 2.1) * 0.31);
    },
    dispose() {
      group.removeFromParent();
      coreGeo.dispose(); coreMat.dispose();
      haloGeo.dispose(); haloMat.dispose();
      ring1Geo.dispose(); ring1Mat.dispose();
      ring2Geo.dispose(); ring2Mat.dispose();
      sparkGeo.dispose(); sparkMat.dispose();
    },
  };
}
