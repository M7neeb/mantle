import * as THREE from 'three';
import { defines, NOISE, quality, uniforms } from '../render/glsl';

/** Kinds of particle. Each moves as a function of its age alone, so nothing needs to be stepped. */
export const SMOKE = 0, DUST = 1, DEBRIS = 2, EMBER = 3, SPARK = 4;

const VERTEX = /* glsl */ `
in vec4 pa; // origin, birth
in vec4 pb; // velocity, life
in vec4 pc; // size at birth, size at death, kind, chance
uniform float clock; uniform vec3 wind; uniform float glow;
out vec2 vUv; out float vAge, vLuck, vKind, vNear; out vec3 vAt;
void main() {
  float t = clock - pa.w, life = pb.w, kind = pc.z;
  vUv = position.xy + .5; vLuck = pc.w; vKind = kind;
  bool lit = kind > 2.5;
  if (t < 0. || t > life || lit != (glow > .5)) { gl_Position = vec4(0., 0., -9., 1.); return; }
  float a = t / life; vAge = a;
  vec3 p = pa.xyz, v = pb.xyz;
  if (kind < .5) {
    // Smoke climbs fast at first, then spreads and drifts with the wind.
    float up = (1. - exp(-t / 9.)) * 9.;
    p += v * up + wind * t * (.4 + a) + vec3(0., up * .08 * (1. + pc.w), 0.);
  } else if (kind < 1.5) {
    p += v * (1. - exp(-t * 1.6)) / 1.6 + wind * t * .3;
  } else if (kind < 2.5) {
    p += v * t + vec3(0., -.0049 * t * t, 0.);
    p.y = max(p.y, pa.y - .002);
  } else {
    p += v * (1. - exp(-t * .9)) / .9 + wind * t * .7 + vec3(0., t * .004 * (1. + pc.w), 0.);
  }
  vAt = p;
  float size = mix(pc.x, pc.y, kind < .5 ? sqrt(a) : a);
  vec4 view = viewMatrix * vec4(p, 1.);
  // A puff right in front of the eye would cover everything with one blur.
  vNear = smoothstep(size * 1.5, size * 9., -view.z) * (kind < .5 ? smoothstep(.15, 1.2, -view.z) : 1.);
  // Turned a little each, so the puffs do not look stamped.
  float turn = pc.w * 6.28 + t * .05 * (pc.w - .5), c = cos(turn), s = sin(turn);
  view.xy += mat2(c, -s, s, c) * position.xy * size;
  gl_Position = projectionMatrix * view;
}`;

const FRAGMENT = /* glsl */ `
in vec2 vUv; in float vAge, vLuck, vKind, vNear; in vec3 vAt; out vec4 color;
uniform vec3 sun, sunTint, skyTint; uniform float day, glow, clock;
${NOISE}
void main() {
  vec2 q = vUv - .5; float r = length(q) * 2.;
  if (vKind > 2.5) {
    float k = smoothstep(1., 0., r); k *= k;
    vec3 hot = mix(vec3(3., 1.5, .5), vec3(1.6, .35, .08), vAge) * (vKind > 3.5 ? 1.6 : 1.);
    color = vec4(hot * k * (1. - vAge) * (.6 + .4 * sin(clock * 30. + vLuck * 60.)), 0.);
    return;
  }
  if (vKind > 1.5) {
    // A broken piece: hard edged and dark.
    float edge = step(r, .7 + .3 * noise(vec3(q * 6., vLuck * 30.)));
    color = vec4(vec3(.05, .045, .04) * (skyTint + sunTint * .5) * edge, edge * (1. - smoothstep(.85, 1., vAge)));
    return;
  }
  float n = noise(vec3(q * 3.2 + vLuck * 17., vAge * 1.5 + vLuck)) * .6 + noise(vec3(q * 7.5 + vLuck * 9., vAge * 3.)) * .3 + noise(vec3(q * 18., vLuck)) * .1;
  float k = smoothstep(1., .25, r + (n - .5) * .9);
  if (k < .01) discard;
  // The side that faces the sun is lighter; the inside is dark.
  vec3 tone = vKind < .5 ? mix(vec3(.13, .12, .115), vec3(.38, .36, .34), vLuck * .5 + vAge * .5) : vec3(.42, .35, .27);
  float face = .5 + .5 * dot(normalize(vec3(q.x, -q.y, .55)), normalize(sun * vec3(1., 1., .3) + vec3(0., 0., .2)));
  vec3 c = tone * (sunTint * face * 1.3 * smoothstep(-.1, .1, sun.y) + skyTint * .55 + .015) * (.55 + .5 * n);
  // Fire below lights the smoke from underneath at night.
  c += vec3(.32, .1, .025) * (1. - day) * smoothstep(.25, 0., vAge) * (1. - smoothstep(.02, .25, vAt.y)) * (vKind < .5 ? 1. : 0.);
  float fade = smoothstep(0., .08, vAge) * (1. - smoothstep(.55, 1., vAge)) * (vKind < .5 ? .42 : .4) * vNear;
  float a = k * fade;
  color = vec4(c * a, a);
}`;

/** Smoke, dust, debris and embers, in a ring that reuses the oldest slot. */
export class Plumes {
  readonly soft: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  readonly glow: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private a: THREE.InstancedBufferAttribute; private b: THREE.InstancedBufferAttribute; private c: THREE.InstancedBufferAttribute;
  private next = 0; private dirty = false;
  readonly most = quality.phone ? 3500 : 12000;

  constructor(light: Record<string, THREE.IUniform>) {
    const g = new THREE.InstancedBufferGeometry(), quad = new THREE.PlaneGeometry(1, 1), n = this.most;
    g.index = quad.index; g.setAttribute('position', quad.getAttribute('position'));
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4).fill(-1e9), 4); this.b = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); this.c = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
    for (const x of [this.a, this.b, this.c]) x.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('pa', this.a); g.setAttribute('pb', this.b); g.setAttribute('pc', this.c); g.instanceCount = n;
    const shared = { clock: light.clock, sun: light.sun, sunTint: light.sunTint, skyTint: light.skyTint, day: light.day, wind: { value: new THREE.Vector3(0.012, 0, 0.005) }, ...uniforms() };
    const make = (glow: number, blend: Partial<THREE.ShaderMaterialParameters>) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERTEX, fragmentShader: FRAGMENT, defines: defines(), uniforms: { ...shared, glow: { value: glow } }, transparent: true, depthWrite: false, ...blend });
    this.soft = new THREE.Mesh(g, make(0, { premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }));
    this.glow = new THREE.Mesh(g, make(1, { blending: THREE.AdditiveBlending }));
    for (const m of [this.soft, this.glow]) { m.frustumCulled = false; }
    this.soft.renderOrder = 2; this.glow.renderOrder = 5;
  }

  /** One particle. Lengths in km, times in seconds. */
  add(kind: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, born: number, life: number, size0: number, size1: number): void {
    const i = this.next, k = i * 4; this.next = (this.next + 1) % this.most;
    this.a.array.set([x, y, z, born], k); this.b.array.set([vx, vy, vz, life], k); this.c.array.set([size0, size1, kind, Math.random()], k);
    this.dirty = true;
  }

  get wind(): THREE.Vector3 { return this.soft.material.uniforms.wind.value; }
  clear(): void { (this.a.array as Float32Array).fill(-1e9); this.dirty = true; }
  update(): void { if (!this.dirty) return; for (const x of [this.a, this.b, this.c]) x.needsUpdate = true; this.dirty = false; }
  dispose(): void { this.soft.geometry.dispose(); this.soft.material.dispose(); this.glow.material.dispose(); }
}
