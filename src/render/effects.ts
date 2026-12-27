import * as THREE from 'three';
import type { V3 } from '../sim/vec';
import { defines, NOISE, quality, uniforms } from './glsl';

export const ANCHORS = 32;
export interface Spray {
  /** Which body it belongs to, or 0 for open space. */
  body: number; at: V3; vel: V3; spread: number; count: number; life: number; size: number; tone: V3; drag?: number; around?: number;
}

/** Every spark is a function of its birth and the clock, so pausing, slow motion and going back all just work. */
export class Effects {
  readonly group = new THREE.Group();
  private most = quality.phone ? 7000 : 22000;
  private next = 0;
  private points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private slots = new Map<number, number>();
  private anchor: THREE.Vector3[] = Array.from({ length: ANCHORS }, () => new THREE.Vector3());
  private last: { pos: V3; vel: V3; time: number }[] = Array.from({ length: ANCHORS }, () => ({ pos: [0, 0, 0], vel: [0, 0, 0], time: 0 }));
  private blasts: { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; wave: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; born: number; life: number; size: number; body: number; at: V3 }[] = [];
  private turn = 0;
  now = 0;
  readonly beam: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;

  constructor() {
    const g = new THREE.BufferGeometry(), n = this.most;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('vel', new THREE.BufferAttribute(new Float32Array(n * 4), 4));
    g.setAttribute('life', new THREE.BufferAttribute(Float32Array.from({ length: n * 4 }, (_, i) => (i % 4 ? 0 : -1e6)), 4));
    g.setAttribute('tone', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { now: { value: 0 }, tall: { value: 900 }, anchor: { value: this.anchor } },
      vertexShader: /* glsl */ `
in vec4 vel; // and drag
in vec4 life; // birth, length, size, anchor
in vec3 tone;
uniform float now, tall; uniform vec3 anchor[${ANCHORS}];
out vec3 vTone; out float vAge;
void main() {
  float t = now - life.x; vAge = 1.; vTone = vec3(0.);
  if (t < 0. || t >= life.y) { gl_Position = vec4(0., 0., -9., 1.); gl_PointSize = 1.; return; }
  vAge = t / life.y;
  float go = vel.w > .001 ? (1. - exp(-vel.w * t)) / vel.w : t;
  vec4 p = modelViewMatrix * vec4(anchor[int(life.w + .5)] + position + vel.xyz * go, 1.);
  gl_Position = projectionMatrix * p;
  float px = life.z * (1. + vAge * 1.4) * tall / max(.01, -p.z);
  vTone = tone * min(1., px * px * .6 + .1);
  gl_PointSize = clamp(px, 1.3, 420.);
}`,
      fragmentShader: /* glsl */ `
in vec3 vTone; in float vAge; out vec4 color;
void main() {
  float d = length(gl_PointCoord - .5) * 2.;
  if (d > 1.) discard;
  float fade = (1. - vAge) * (1. - vAge) * smoothstep(0., .04, vAge + .02);
  color = vec4(mix(vTone, vTone * vec3(1., .42, .18), vAge) * (exp(-d * d * 4.5) - .011) * fade * .42, 1.);
}` }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    this.group.add(this.points);

    const sphere = new THREE.IcosahedronGeometry(1, 5), disc = new THREE.RingGeometry(0.02, 1, 72, 1).rotateX(-Math.PI / 2);
    for (let i = 0; i < 14; i++) {
      const u = { ...uniforms(), age: { value: 0 }, seed: { value: 0 }, tone: { value: new THREE.Vector3() } };
      const mesh = new THREE.Mesh(sphere, new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3, defines: defines(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: u,
        vertexShader: `out vec3 vP, vN, vV; void main() { vP = position; vN = normalize(normalMatrix * position); vec4 p = modelViewMatrix * vec4(position, 1.); vV = normalize(-p.xyz); gl_Position = projectionMatrix * p; }`,
        fragmentShader: /* glsl */ `
in vec3 vP, vN, vV; out vec4 color; uniform float age, seed; uniform vec3 tone;
${NOISE}
void main() {
  float view = max(0., dot(normalize(vN), normalize(vV)));
  float n = cloud(vP * 3.2 + seed - age * 1.4), m = cloud(vP * 8. + n * 3. + seed);
  float r = ridges(vP * 4. + n * 2.5 + seed);
  float body = smoothstep(age * .8 + .1, age * .8 + .42, n * .55 + m * .35 + r * .25) * pow(view, 1.6);
  float heat = (1. - age) * (1. - age) * (.25 + r * 1.15 + m * .6);
  color = vec4(glowing(heat) * tone * body * (1. - age) * .62, 1.);
}` }));
      const wave = new THREE.Mesh(disc, new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3, defines: defines(), transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: u,
        vertexShader: `out vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
        fragmentShader: /* glsl */ `
in vec3 vP; out vec4 color; uniform float age, seed; uniform vec3 tone;
${NOISE}
void main() {
  float r = length(vP.xz), n = noise(vec3(normalize(vP.xz) * 5., seed));
  float band = smoothstep(.84, .98, r) * smoothstep(1., .98, r);
  color = vec4(tone * vec3(1.6, 1., .7) * band * band * (.5 + n) * pow(1. - age, 2.2) * .35, 1.);
}` }));
      mesh.visible = wave.visible = false;
      mesh.renderOrder = wave.renderOrder = 4;
      this.group.add(mesh, wave);
      this.blasts.push({ mesh, wave, born: -1e6, life: 1, size: 1, body: 0, at: [0, 0, 0] });
    }
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 20, 1, true).translate(0, 0.5, 0), new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, defines: defines(), transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { ...uniforms(), tone: { value: new THREE.Vector3(3, 0.7, 0.3) } },
      vertexShader: `out vec3 vN, vV; out float vY; void main() { vY = position.y; vN = normalize(normalMatrix * vec3(position.x, 0., position.z)); vec4 p = modelViewMatrix * vec4(position, 1.); vV = normalize(-p.xyz); gl_Position = projectionMatrix * p; }`,
      fragmentShader: `in vec3 vN, vV; in float vY; out vec4 color; uniform vec3 tone; ${NOISE} void main() { float k = abs(dot(normalize(vN), normalize(vV))); color = vec4((tone * pow(k, 2.) + vec3(3.) * pow(k, 9.)) * (.8 + .4 * noise(vec3(vY * 40. - time * 30., 0., 0.))) * smoothstep(1., .6, vY), 1.); }` }));
    this.beam.visible = false; this.beam.frustumCulled = false;
    this.group.add(this.beam);
  }

  /** Shows every kind of effect for a moment, to have their shaders built. */
  show(on: boolean): void { this.beam.visible = on; for (const b of this.blasts) b.mesh.visible = b.wave.visible = on; }

  private slot(body: number): number {
    if (!body) return 0;
    const own = this.slots.get(body);
    if (own !== undefined) return own;
    for (let i = 1; i < ANCHORS; i++) if (![...this.slots.values()].includes(i)) { this.slots.set(body, i); return i; }
    const [first, i] = this.slots.entries().next().value!;
    this.slots.delete(first); this.slots.set(body, i);
    return i;
  }

  spray(s: Spray): void {
    const now = this.now;
    const g = this.points.geometry, pos = g.getAttribute('position').array, vel = g.getAttribute('vel').array, life = g.getAttribute('life').array, tone = g.getAttribute('tone').array, slot = this.slot(s.body);
    const count = Math.round(s.count * (quality.phone ? 0.45 : 1)), l = Math.hypot(...s.vel);
    for (let k = 0; k < count; k++) {
      const i = this.next = (this.next + 1) % this.most, r = () => (Math.random() + Math.random() + Math.random()) / 1.5 - 1, fast = 0.35 + Math.random() * 0.9;
      for (let c = 0; c < 3; c++) { pos[i * 3 + c] = s.at[c] + r() * (s.around ?? 0); vel[i * 4 + c] = s.vel[c] * fast + r() * s.spread * (l || 1); tone[i * 3 + c] = s.tone[c]; }
      vel[i * 4 + 3] = s.drag ?? 0;
      life[i * 4] = now; life[i * 4 + 1] = s.life * (0.4 + Math.random() * 0.8); life[i * 4 + 2] = s.size * (0.4 + Math.random()); life[i * 4 + 3] = slot;
    }
    for (const k of ['position', 'vel', 'life', 'tone']) g.getAttribute(k).needsUpdate = true;
  }

  blast(body: number, at: V3, size: number, life: number, tone: V3, now: number, up?: V3): void {
    const b = this.blasts[this.turn = (this.turn + 1) % this.blasts.length];
    Object.assign(b, { born: now, life, size, body, at });
    this.slot(body);
    const u = b.mesh.material.uniforms;
    u.seed.value = Math.random() * 50; (u.tone.value as THREE.Vector3).set(...tone);
    b.wave.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...(up ?? [0, 1, 0])).normalize());
  }

  /** Bodies that are gone keep drifting, so the sparks do not stop dead with them. */
  update(now: number, origin: V3, bodies: { id: number; pos: V3; vel: V3 }[], tall: number): void {
    for (const b of bodies) { const i = this.slots.get(b.id); if (i !== undefined) this.last[i] = { pos: [...b.pos], vel: [...b.vel], time: now }; }
    for (let i = 0; i < ANCHORS; i++) { const l = this.last[i], t = i ? now - l.time : 0; this.anchor[i].set(l.pos[0] + l.vel[0] * t - origin[0], l.pos[1] + l.vel[1] * t - origin[1], l.pos[2] + l.vel[2] * t - origin[2]); }
    this.points.material.uniforms.now.value = now; this.points.material.uniforms.tall.value = tall;
    for (const b of this.blasts) {
      const age = (now - b.born) / b.life;
      b.mesh.visible = b.wave.visible = age >= 0 && age < 1;
      if (!b.mesh.visible) continue;
      b.mesh.material.uniforms.age.value = age;
      b.mesh.position.copy(this.anchor[this.slots.get(b.body) ?? 0]).add(new THREE.Vector3(...b.at)); b.wave.position.copy(b.mesh.position);
      b.mesh.scale.setScalar(b.size * (0.25 + 0.75 * (1 - (1 - age) ** 3))); b.wave.scale.setScalar(b.size * 3.2 * (1 - (1 - age) ** 2.4) + 0.001);
    }
  }

  /** After going back, what had not happened yet must not happen by itself. */
  forget(after: number): void {
    const life = this.points.geometry.getAttribute('life');
    for (let i = 0; i < this.most; i++) if (life.array[i * 4] > after) life.array[i * 4] = -1e6;
    life.needsUpdate = true;
    for (const b of this.blasts) if (b.born > after) b.born = -1e6;
  }
}
