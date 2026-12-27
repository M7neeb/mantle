import * as THREE from 'three';

/** Random values on a grid that repeats every 64 steps. Reading it costs one look-up where working noise out costs eight. */
export function noiseTexture(): THREE.Data3DTexture {
  const n = 64, data = new Uint16Array(n * n * n);
  let s = 0x9e3779b9;
  for (let i = 0; i < data.length; i++) {
    s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d); s = Math.imul(s ^ (s >>> 12), 0x297a2d39); s ^= s >>> 15; s = (s + 0x6d2b79f5) | 0;
    data[i] = THREE.DataUtils.toHalfFloat((s >>> 0) / 4294967296);
  }
  const t = new THREE.Data3DTexture(data, n, n, n);
  t.format = THREE.RedFormat; t.type = THREE.HalfFloatType;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

export const shared = { noise3: { value: null as THREE.Data3DTexture | null }, time: { value: 0 }, sky: { value: null as THREE.CubeTexture | null } };
export const quality = { phone: false, octaves: 5 };

export const NOISE = /* glsl */ `
precision highp sampler3D;
uniform sampler3D noise3;
uniform float time;
const float PI = 3.14159265;
float grain(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float noise(vec3 p) { vec3 i = floor(p), f = p - i; return textureLod(noise3, (i + f * f * (3. - 2. * f) + .5) / 64., 0.).r; }
float cloud(vec3 p) { float s = 0., k = .5; for (int i = 0; i < OCTAVES; i++) { s += noise(p) * k; p = p * 2.07 + 3.1; k *= .5; } return s; }
float ridges(vec3 p) {
  float s = 0., k = .55, was = 1.;
  for (int i = 0; i < OCTAVES; i++) { float n = 1. - abs(noise(p) * 2. - 1.); n *= n; s += n * k * was; was = clamp(n * 1.6, 0., 1.); p = p * 2.13 + 7.7; k *= .5; }
  return s;
}
vec2 meets(vec3 o, vec3 d, float r) {
  float b = dot(o, d), c = dot(o, o) - r * r, h = b * b - c;
  if (h < 0.) return vec2(-1.);
  h = sqrt(h);
  return vec2(-b - h, -b + h);
}
/* The place on a map of the globe. */
vec2 globe(vec3 p) { return vec2(atan(p.z, p.x) / (2. * PI) + .5, acos(clamp(p.y, -1., 1.)) / PI); }
vec3 unglobe(vec2 uv) { float a = (uv.x - .5) * 2. * PI, u = uv.y * PI, s = sin(u); return vec3(cos(a) * s, cos(u), sin(a) * s); }
/* The colour of something that glows, from dull red to white. */
vec3 glowing(float t) {
  vec3 c = mix(vec3(.03, .003, .0), vec3(.42, .035, .004), smoothstep(.08, .45, t));
  c = mix(c, vec3(1.25, .27, .025), smoothstep(.4, .95, t));
  return mix(c, vec3(2.1, 1.05, .3), smoothstep(1., 1.9, t));
}`;

export const uniforms = () => ({ noise3: shared.noise3, time: shared.time });
export const defines = () => ({ OCTAVES: quality.octaves });
