import * as THREE from 'three';
import type { Belt } from '../sim/body';
import type { EarthData } from '../sim/nations';
import { placeAt } from '../sim/nations';
import { random, type V3 } from '../sim/vec';
import { defines, NOISE, quality, uniforms } from './glsl';
import { LIFT } from './planet';

/** Every stone of a belt is a function of the clock, so belts cost nothing to pause or rewind. */
export function beltMesh(belt: Belt, pull: number): THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> {
  const base = belt.kind === 'mirrors' ? new THREE.CircleGeometry(1, 6) : belt.kind === 'satellites' ? new THREE.BoxGeometry(2.4, 0.3, 0.7) : new THREE.IcosahedronGeometry(1, 0);
  const g = new THREE.InstancedBufferGeometry(), n = Math.round(belt.count * (quality.phone ? 0.5 : 1)), rnd = random(belt.seed * 977), place = new Float32Array(n * 4), way = new Float32Array(n * 4);
  g.index = base.index; g.setAttribute('position', base.getAttribute('position')); g.setAttribute('normal', base.getAttribute('normal'));
  for (let i = 0; i < n; i++) {
    const wild = belt.kind !== 'rocks', lump = (rnd() + rnd() + rnd()) / 1.5 - 1, r = belt.r + (wild ? (rnd() - 0.5) * belt.wide : lump * belt.wide);
    const size = belt.kind === 'rocks' ? Math.min(belt.r, 40) * (0.0008 + 0.004 * rnd() ** 7) : belt.kind === 'mirrors' ? belt.r * 0.018 : belt.r * 0.0026;
    place.set([r, rnd() * Math.PI * 2, wild ? 0 : (rnd() - 0.5) * belt.r * 0.05, size], i * 4);
    way.set([wild ? Math.acos(rnd() * 2 - 1) : 0, rnd() * Math.PI * 2, rnd(), Math.sqrt(pull / r ** 3)], i * 4);
  }
  g.setAttribute('place', new THREE.InstancedBufferAttribute(place, 4)); g.setAttribute('way', new THREE.InstancedBufferAttribute(way, 4));
  g.instanceCount = n;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, side: THREE.DoubleSide,
    uniforms: { ...uniforms(), sun: { value: new THREE.Vector3() }, pixel: { value: 0.001 }, sort: { value: ['rocks', 'satellites', 'mirrors'].indexOf(belt.kind) }, light: { value: 1 } },
    vertexShader: /* glsl */ `
in vec4 place, way; // radius, start, height, size; tilt, direction of the tilt, chance, speed
uniform float time, pixel; uniform int sort; uniform vec3 sun;
out vec3 vN, vS; out float vLuck, vFade;
vec3 spun(vec3 p, vec3 k, float a) { return p * cos(a) + cross(k, p) * sin(a) + k * dot(k, p) * (1. - cos(a)); }
void main() {
  float a = -(place.y + time * way.w);
  vec3 lean = vec3(cos(way.y), 0., sin(way.y)), at = spun(vec3(cos(a) * place.x, 0., sin(a) * place.x), lean, way.x) + vec3(0., place.z, 0.);
  float far = length((modelViewMatrix * vec4(at, 1.)).xyz), least = pixel * far * (sort == 1 ? .4 : .75), size = max(place.w, least);
  vFade = clamp(place.w / least, .3, 1.); vLuck = way.z;
  vec3 p, n;
  if (sort == 2) {
    vec3 out_ = normalize(at), u = normalize(cross(out_, vec3(.01, 1., .02))), v = cross(out_, u);
    p = u * position.x + v * position.y; n = -out_;
  } else {
    vec3 k = normalize(vec3(sin(way.z * 40.), cos(way.z * 70.), .3)); float t = time * (.3 + way.z) * (sort == 0 ? 1. : .3) + way.z * 60.;
    p = spun(position, k, t); n = spun(normal, k, t);
    if (sort == 0) p *= vec3(1., .6 + .5 * way.z, .85);
  }
  vN = n; vS = normalize(sun - at);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(at + p * size, 1.);
}`,
    fragmentShader: /* glsl */ `
in vec3 vN, vS; in float vLuck, vFade; out vec4 color; uniform int sort; uniform float light;
void main() {
  vec3 n = normalize(vN); float d = dot(n, vS) * (sort == 2 ? 1. : 1.);
  if (sort == 2) { bool lit = gl_FrontFacing == false; color = vec4((lit ? vec3(1.5, 1.1, .6) * (.7 + .6 * vLuck) : vec3(.035, .045, .07) + vec3(.3, .16, .05) * step(.93, vLuck)) * light, 1.); return; }
  vec3 tone = sort == 1 ? vec3(.6, .64, .7) : mix(vec3(.34, .29, .24), vec3(.56, .53, .5), vLuck);
  color = vec4(tone * (max(0., d) * 1.4 + .03) * vFade * light, 1.);
}` }));
  m.frustumCulled = false;
  return m;
}

export interface Saucer { at: V3; up: V3; size: number; seed: number }
/** Visitors: a disc, a dome and a ring of lamps, all in one draw. */
export function saucers(): THREE.InstancedMesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const line = [[0, -0.12], [0.35, -0.16], [0.7, -0.1], [1, 0], [0.72, 0.1], [0.42, 0.16], [0.36, 0.28], [0.24, 0.4], [0, 0.46]].map(([x, y]) => new THREE.Vector2(x, y));
  const g = new THREE.LatheGeometry(line, 36);
  const m = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, side: THREE.DoubleSide, uniforms: { ...uniforms(), sun: { value: new THREE.Vector3(1, 0, 0) } },
    vertexShader: `out vec3 vP, vN, vV, vW; void main() { vP = position; vec4 p = modelMatrix * instanceMatrix * vec4(position, 1.); vN = normalize(mat3(instanceMatrix) * normal); vW = p.xyz; vV = normalize(cameraPosition - p.xyz); gl_Position = projectionMatrix * viewMatrix * p; }`,
    fragmentShader: `in vec3 vP, vN, vV, vW; out vec4 color; uniform float time; uniform vec3 sun;
void main() {
  vec3 n = normalize(vN); if (dot(n, vV) < 0.) n = -n;
  float r = length(vP.xz), a = atan(vP.z, vP.x), plate = step(.06, abs(fract(a * 3.8197 + .5) - .5)) * .3 + .7;
  vec3 c = vec3(.34, .37, .4) * plate * (max(0., dot(n, normalize(sun - vW))) * 1.3 + .12) + vec3(.35, .45, .5) * pow(max(0., dot(n, normalize(vV + normalize(sun - vW)))), 40.);
  if (vP.y > .17) c = mix(vec3(.05, .2, .14), vec3(.5, 1.5, .9), pow(1. - max(0., dot(n, vV)), 2.)) + c * .4;
  float lamp = smoothstep(.35, .1, abs(fract(a * 1.90986 + time * .8) - .5)) * smoothstep(.12, .03, abs(r - .84)) * step(vP.y, .02);
  c += vec3(.5, 2.2, 1.2) * lamp + vec3(.35, 1.9, 1.) * smoothstep(.3, .05, r) * step(vP.y, 0.);
  color = vec4(c, 1.);
}` }), 40);
  m.frustumCulled = false; m.count = 0;
  return m;
}

/** A dome of light around a world. `hits` are where rocks struck it, and how long ago. */
export function shieldLook(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, defines: defines(), transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { ...uniforms(), eye: { value: new THREE.Vector3() }, power: { value: 1 }, at: { value: 1.3 }, hits: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 1, 0, 99)) } },
    vertexShader: `out vec3 vP; uniform float at; void main() { vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(vP * at, 1.); }`,
    fragmentShader: /* glsl */ `
in vec3 vP; out vec4 color; uniform vec3 eye; uniform float power, at; uniform vec4 hits[4];
${NOISE}
float cells(vec2 p) { p.x *= 1.1547; p.y += mod(floor(p.x), 2.) * .5; p = abs(fract(p) - .5); return abs(max(p.x * 1.5 + p.y, p.y * 2.) - 1.); }
void main() {
  vec3 n = normalize(vP); float view = abs(dot(n, normalize(n * at - eye)));
  vec3 w = pow(abs(n), vec3(6.)); w /= w.x + w.y + w.z;
  float net = cells(n.yz * 11.) * w.x + cells(n.xz * 11.) * w.y + cells(n.xy * 11.) * w.z, line = smoothstep(.14, .02, net);
  float glow_ = pow(1. - view, 3.) * .5 + line * .05 * (.5 + noise(n * 4. + time * .3));
  for (int i = 0; i < 4; i++) {
    float t = hits[i].w; if (t > 2.) continue;
    float d = acos(clamp(dot(n, hits[i].xyz), -1., 1.));
    glow_ += (exp(-pow((d - t * .9) / .06, 2.)) * .8 + exp(-d * 7.) * 1.6 * exp(-t * 3.) + line * exp(-d * 2.5) * .9) * (1. - t / 2.);
  }
  color = vec4(mix(vec3(1., .3, .12), vec3(.25, .75, 1.), smoothstep(.1, .5, power)) * glow_, 1.);
}` });
}

/** Lines between countries. They follow the ground up and down, craters included. */
export function borderLines(earth: EarthData, lines = earth.borders): THREE.LineSegments<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const pos: number[] = [];
  for (const line of lines) {
    let was: V3 | undefined;
    for (let i = 0; i < line.length; i += 2) {
      const p = placeAt(line[i] / 100, line[i + 1] / 100);
      if (was) {
        const steps = Math.max(1, Math.ceil(Math.hypot(p[0] - was[0], p[1] - was[1], p[2] - was[2]) / 0.02));
        for (let k = 0; k < steps; k++) for (const t of [k / steps, (k + 1) / steps]) pos.push(...([0, 1, 2] as const).map((c) => was![c] + (p[c] - was![c]) * t));
      }
      was = p;
    }
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const l = new THREE.LineSegments(g, new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, transparent: true, depthWrite: false,
    uniforms: { mapA: { value: null }, sea: { value: 0 }, eye: { value: new THREE.Vector3() }, strong: { value: 0 } },
    vertexShader: /* glsl */ `
${LIFT}
uniform sampler2D mapA; uniform float sea; uniform vec3 eye; out float vShow;
void main() {
  vec3 n = normalize(position);
  vec4 a = textureLod(mapA, vec2(atan(n.z, n.x) / 6.2831853 + .5, acos(clamp(n.y, -1., 1.)) / 3.14159265), 0.);
  vec3 p = n * (1. + lift(max(a.r, sea)) + .0022);
  vShow = smoothstep(.02, .3, dot(n, normalize(eye - p))) * smoothstep(-.003, .004, a.r - sea) * smoothstep(.4, .1, a.g);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
}`,
    fragmentShader: `in float vShow; out vec4 color; uniform float strong; void main() { color = vec4(vec3(1., .93, .8), vShow * strong); }` }));
  l.frustumCulled = false; l.renderOrder = 1;
  return l;
}
