import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";

const FilmicGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uExposure: { value: 1.04 },
    uVignette: { value: 0.15 },
    uTime: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uExposure;
    uniform float uVignette;
    uniform float uTime;
    varying vec2 vUv;

    vec3 toLinear(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }
    vec3 toSRGB(vec3 c) { return pow(max(c, 0.0), vec3(1.0 / 2.2)); }
    vec3 aces(vec3 x) {
      const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
      return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
    }

    float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

    void main() {
      vec3 raw = texture2D(tDiffuse, vUv).rgb;
      // Engine shaders output display-encoded sRGB values with ColorManagement off;
      // convert through linear space for true ACES Filmic highlight rolloff without muddy midtones.
      vec3 lin = toLinear(raw) * uExposure;
      vec3 col = toSRGB(aces(lin));
      // Blend slightly with raw to preserve crisp bright architectural colors & signage
      col = mix(raw, col, 0.68);

      // Subtle warm highlight / cool shadow split-tone film grade
      float y = luma(col);
      vec3 shadowTint = vec3(0.95, 0.98, 1.04);
      vec3 highTint = vec3(1.04, 1.00, 0.95);
      col *= mix(shadowTint, highTint, smoothstep(0.18, 0.85, y));

      // Gentle S-curve micro-contrast
      col = mix(col, smoothstep(0.0, 1.0, col), 0.12);

      // Soft cinematic edge vignette
      vec2 d = vUv - 0.5;
      float vig = 1.0 - smoothstep(0.36, 0.88, length(d) * 1.15) * uVignette;
      col *= vig;

      // Subtle animated dither/grain to prevent sky banding
      float g = fract(sin(dot(gl_FragCoord.xy + vec2(fract(uTime) * 43.0, 0.0), vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
      col += g * 0.007;

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

/** HDR MSAA + Stencil EffectComposer with ACES Filmic tone mapping, selective bloom, color grade, and vignette. */
export function buildCinemaPost(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const w = Math.max(1, size.x), h = Math.max(1, size.y);

  const target = new THREE.WebGLRenderTarget(w, h, {
    type: THREE.HalfFloatType,
    samples: 4,
    stencilBuffer: true,
    depthBuffer: true,
  });

  const composer = new EffectComposer(renderer, target);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.18, 0.40, 0.90);
  composer.addPass(bloomPass);

  const gradePass = new ShaderPass(FilmicGradeShader);
  gradePass.uniforms.uExposure.value = 1.16;
  composer.addPass(gradePass);

  return {
    render(night: number, tourActive: boolean, time: number) {
      bloomPass.strength = 0.16 + night * 0.28;
      gradePass.uniforms.uVignette.value = tourActive ? 0.28 : 0.14;
      gradePass.uniforms.uTime.value = time;
      composer.render();
    },
    resize(width: number, height: number, ratio: number) {
      composer.setPixelRatio(ratio);
      composer.setSize(width, height);
      bloomPass.resolution.set(Math.max(1, width * ratio), Math.max(1, height * ratio));
    },
    dispose() {
      bloomPass.dispose();
      target.dispose();
      composer.dispose();
    },
  };
}
