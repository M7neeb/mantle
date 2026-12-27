export type V3 = [number, number, number];

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: V3): V3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (x: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));

/** Small repeatable random source (mulberry32). */
export function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function onSphere(rnd: () => number): V3 {
  const y = rnd() * 2 - 1, a = rnd() * Math.PI * 2, s = Math.sqrt(1 - y * y);
  return [Math.cos(a) * s, y, Math.sin(a) * s];
}

/** From world axes to the turned globe: the axis leans over by `tilt`, then the globe turns by `angle`. */
export function toLocal(v: V3, tilt: number, angle: number): V3 {
  const ct = Math.cos(-tilt), st = Math.sin(-tilt), x = v[0] * ct - v[1] * st, y = v[0] * st + v[1] * ct;
  const ca = Math.cos(-angle), sa = Math.sin(-angle);
  return [x * ca + v[2] * sa, y, -x * sa + v[2] * ca];
}

export function toWorld(v: V3, tilt: number, angle: number): V3 {
  const ca = Math.cos(angle), sa = Math.sin(angle), x = v[0] * ca + v[2] * sa, z = -v[0] * sa + v[2] * ca;
  const ct = Math.cos(tilt), st = Math.sin(tilt);
  return [x * ct - v[1] * st, x * st + v[1] * ct, z];
}
