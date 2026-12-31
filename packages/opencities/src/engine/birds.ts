import * as THREE from "three";
import type { Ground } from "./hills.ts";

type BirdUniforms = {
  uTime: { value: number };
  uHorizon: { value: THREE.Color };
  uBeam: { value: THREE.Vector3 };
  uShade: { value: THREE.Vector3 };
  uNight: { value: number };
  uStorm: { value: number };
  uFar: { value: number };
  uCinema: { value: number };
};

type BirdState = {
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  alt: number;
  speed: number;
  angle: number;
  dir: number;
  bobPhase: number;
  scale: number;
};

const COUNT = 72;

const vertexShader = /* glsl */ `
  attribute float aPhase;
  uniform float uTime;
  varying vec3 vNormal2;
  varying float vDist;
  varying float vTip;
  void main() {
    vec3 p = position;
    float wing = abs(p.x);
    vTip = smoothstep(0.18, 0.9, wing);
    // Occasional gliding pause blended with organic wingbeat
    float glide = smoothstep(-0.3, 0.5, sin(uTime * 0.45 + aPhase * 2.1));
    float flap = sin(uTime * 6.8 + aPhase) * 0.52 * (0.35 + 0.65 * glide);
    if (wing > 0.14) p.y += flap * wing;
    vNormal2 = normalize(mat3(instanceMatrix) * normal);
    vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
    vDist = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uHorizon;
  uniform vec3 uBeam;
  uniform vec3 uShade;
  uniform float uFar;
  varying vec3 vNormal2;
  varying float vDist;
  varying float vTip;
  void main() {
    vec3 base = mix(vec3(0.95, 0.96, 0.97), vec3(0.46, 0.50, 0.55), vTip * 0.85);
    vec3 c = base * (0.62 * uShade + 0.48 * uBeam * (0.5 + 0.5 * abs(vNormal2.y)));
    gl_FragColor = vec4(mix(c, uHorizon, smoothstep(uFar * 0.35, uFar * 1.15, vDist)), 1.0);
  }
`;

/** Soaring flocks of coastal gulls / birds rendered in one instanced draw call. */
export function buildBirds(ground: Ground, reach: number, uniforms: BirdUniforms) {
  // Stylized crisp 2-wing bird mesh (spans ±0.85 m, length ~0.7 m)
  const positions = new Float32Array([
    // Body center-to-tail ridge
    0, 0.05, 0.38,  -0.14, 0, 0.0,   0.14, 0, 0.0,
    -0.14, 0, 0.0,   0, 0.02, -0.35, 0.14, 0, 0.0,
    // Left wing inner
    -0.14, 0, 0.08, -0.52, 0.04, 0.02, -0.14, 0, -0.18,
    // Left wing outer
    -0.52, 0.04, 0.02, -0.88, -0.02, -0.18, -0.14, 0, -0.18,
    // Right wing inner
    0.14, 0, 0.08,  0.14, 0, -0.18,  0.52, 0.04, 0.02,
    // Right wing outer
    0.52, 0.04, 0.02, 0.14, 0, -0.18, 0.88, -0.02, -0.18,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.computeVertexNormals();

  const phases = new Float32Array(COUNT);
  const birds: BirdState[] = [];
  let seed = 1337;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  // 5 thermal flocks across the city within 0.45 * reach
  const flockCount = 5;
  const span = Math.min(reach * 0.45, 1600);
  const flocks = Array.from({ length: flockCount }, (_, i) => {
    const a = (i / flockCount) * Math.PI * 2 + 0.35;
    const dist = i === 0 ? span * 0.22 : span * (0.45 + rand() * 0.45);
    return {
      cx: Math.cos(a) * dist,
      cz: Math.sin(a) * dist,
      baseAlt: 62 + rand() * 78,
      dir: rand() > 0.5 ? 1 : -1,
    };
  });

  for (let i = 0; i < COUNT; i++) {
    const f = flocks[i % flockCount];
    phases[i] = rand() * Math.PI * 2;
    birds.push({
      cx: f.cx + (rand() - 0.5) * 90,
      cz: f.cz + (rand() - 0.5) * 90,
      rx: 65 + rand() * 145,
      rz: 55 + rand() * 125,
      alt: f.baseAlt + (rand() - 0.5) * 26,
      speed: 0.14 + rand() * 0.11,
      angle: rand() * Math.PI * 2,
      dir: f.dir,
      bobPhase: rand() * Math.PI * 2,
      scale: 1.15 + rand() * 0.85,
    });
  }
  geo.setAttribute("aPhase", new THREE.InstancedBufferAttribute(phases, 1));

  const mat = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uTime: uniforms.uTime,
      uHorizon: uniforms.uHorizon,
      uBeam: uniforms.uBeam,
      uShade: uniforms.uShade,
      uFar: uniforms.uFar,
    },
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.InstancedMesh(geo, mat, COUNT);
  mesh.frustumCulled = false;
  mesh.renderOrder = 18;
  const dummy = new THREE.Object3D();

  const update = (dt: number) => {
    const t = uniforms.uTime.value;
    for (let i = 0; i < COUNT; i++) {
      const b = birds[i];
      b.angle += b.dir * b.speed * dt;
      const x = b.cx + Math.cos(b.angle) * b.rx;
      const z = b.cz + Math.sin(b.angle * 1.0) * b.rz + Math.sin(b.angle * 2.0) * b.rz * 0.18;
      const dx = -b.dir * Math.sin(b.angle) * b.rx;
      const dz = b.dir * (Math.cos(b.angle) * b.rz + Math.cos(b.angle * 2.0) * b.rz * 0.36);
      const y = ground(x, z) + b.alt + Math.sin(t * 0.7 + b.bobPhase) * 4.5;
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, Math.atan2(dx, dz), -b.dir * 0.24, "YXZ");
      dummy.scale.setScalar(b.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  update(0);

  return {
    mesh,
    update,
    follow(distance: number) {
      mesh.visible = distance <= 3000 && uniforms.uNight.value <= 0.72 && uniforms.uCinema.value >= 0.05;
    },
    dispose() {
      mesh.removeFromParent();
      geo.dispose();
      mat.dispose();
    },
  };
}
