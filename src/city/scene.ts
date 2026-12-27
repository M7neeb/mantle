import * as THREE from 'three';
import { defines, NOISE, quality, uniforms } from '../render/glsl';
import { reach, TWISTER, type Blow } from './blast';
import { forget, type Land } from './ground';
import { DEBRIS, DUST, EMBER, Plumes, SMOKE, SPARK } from './plumes';

/** Something that happened, and when on the clock of the city. */
export interface Deed extends Blow { id: string; time: number; /** Leaves a hole. */ hole: boolean }
export const DEEDS = 10;
const CLOUDS = 3;

/** How long after the flash the shock reaches a place. Faster than the real one, or nobody would wait for it. */
export const shockSpeed = (kt: number) => Math.max(0.42, reach(Math.max(kt, 0.01)).glass / 8);

const SHARED = /* glsl */ `
uniform float clock, day, ruin;
uniform vec3 sun, sunTint, skyTint;
uniform vec4 deedA[${DEEDS}]; // x, z, time, sort (1 blast, 2 quake, 3 tornado)
uniform vec4 deedB[${DEEDS}]; // cube root of the yield, fireball, burns, speed of the shock
uniform vec4 deedC[${DEEDS}]; // way of a tornado, hole
uniform sampler2D relief; uniform vec4 reliefAt;
float ground(vec2 p) {
  vec2 u = (p - reliefAt.xy) / reliefAt.z; vec2 e = min(u, 1. - u);
  float d2 = dot(p, p);
  return textureLod(relief, u, 0.).r * smoothstep(0., .12, min(e.x, e.y)) - d2 / 12742.;
}
/* How broken a place is, how scorched, and how much burns there now. */
vec3 harm(vec2 p, float strong) {
  vec3 h = vec3(0.);
  for (int i = 0; i < ${DEEDS}; i++) {
    vec4 a = deedA[i], b = deedB[i]; float age = clock - a.z;
    if (a.w < .5 || age < 0.) continue;
    float d = distance(p, a.xy);
    if (a.w < 1.5) {
      float t = age - d / b.w, psi = 5. * pow(max(d, .001) / b.x / .68, -1.66), broke = smoothstep(strong * .5, strong, psi);
      if (t > 0.) h.x = max(h.x, broke * smoothstep(0., 1.8, t));
      float burn = smoothstep(b.z * 1.02, b.z * .55, d) * smoothstep(0., .5, age);
      h.y = max(h.y, max(burn, broke * step(0., t)));
      h.z = max(h.z, burn * exp(-age / 55.) * smoothstep(.2, 2., age));
    } else if (a.w < 2.5) {
      float k = exp(-d * d / 200.) * smoothstep(0., 9., age);
      h.x = max(h.x, smoothstep(strong * .055, strong * .055 + .12, k * .95)); h.y = max(h.y, h.x * .3);
      h.z = max(h.z, h.x * .25 * exp(-age / 60.));
    } else {
      vec2 w = deedC[i].xy; float on = clamp(dot(p - a.xy, w), 0., min(${TWISTER.long.toFixed(1)}, age * .42));
      float off = distance(p, a.xy + w * on), k = smoothstep(${TWISTER.wide.toFixed(2)}, ${(TWISTER.wide * 0.35).toFixed(3)}, off + strong * .009);
      h.x = max(h.x, k); h.y = max(h.y, k * .25);
    }
  }
  return h;
}
vec3 air(vec3 c, vec3 at, vec3 eye) {
  float d = distance(at, eye), low = exp(-max(0., eye.y) / 9.);
  vec3 haze = mix(skyTint * .85, sunTint * .6, .25 * day);
  return mix(c, haze, (1. - exp(-d / mix(230., 95., low))) * .92);
}`;

const GROUND_V = /* glsl */ `
${SHARED}
out vec3 vAt;
void main() { vec3 p = position; p.y = ground(p.xz); vAt = p; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`;
const GROUND_F = /* glsl */ `
in vec3 vAt; out vec4 color;
${NOISE}${SHARED}
uniform sampler2D pic0, pic1, pic2, pic3, mask; uniform vec4 picAt[4]; uniform vec4 maskAt;
uniform float crowd, seaside, base, gain;
vec4 pick(sampler2D t, vec4 at, vec2 p) { vec2 u = (p - at.xy) / at.z, e = min(u, 1. - u); vec4 q = texture(t, u); /* Where a tile is missing the coarser picture shows. */ return vec4(q.rgb / max(q.a, .01), smoothstep(.0, .06, min(e.x, e.y)) * step(.5, at.w) * smoothstep(.6, 1., q.a)); }
void main() {
  vec2 p = vAt.xz; float far = distance(cameraPosition, vAt);
  vec3 c = mix(vec3(.10, .12, .07), vec3(.2, .18, .14), noise(vec3(p * .6, 1.)));
  vec4 q = pick(pic3, picAt[3], p); c = mix(c, q.rgb, q.a); q = pick(pic2, picAt[2], p); c = mix(c, q.rgb, q.a);
  q = pick(pic1, picAt[1], p); c = mix(c, q.rgb, q.a); q = pick(pic0, picAt[0], p); c = mix(c, q.rgb, q.a);
  c *= gain;
  vec2 mu = (p - maskAt.xy) / maskAt.z; vec2 me = min(mu, 1. - mu);
  vec3 m = texture(mask, mu).rgb * step(0., min(me.x, me.y));
  float close = smoothstep(14., 3., far), speck = noise(vec3(p * 260., 0.)) * .6 + noise(vec3(p * 900., 4.)) * .4;
  c *= mix(1., .82 + .36 * speck, close);
  c = mix(c, vec3(.105, .105, .11) * (.85 + .3 * speck), m.r * .8 * close);
  c = mix(c, c * vec3(.72, 1., .55) * (.8 + .4 * speck), smoothstep(.1, .3, m.b) * close);
  // The slope from the heights, so hills have a sunny side.
  float e = max(.05, far * .004); vec2 o = vec2(e, 0.);
  vec3 n = normalize(vec3(ground(p - o.xy) - ground(p + o.xy), 2. * e, ground(p - o.yx) - ground(p + o.yx)));
  float sea = max(smoothstep(.45, .6, m.g), seaside * step(vAt.y + base + dot(p, p) / 12742., .0006) * smoothstep(110., 24., length(p)));
  vec3 h = harm(p, 3.4);
  float lamp = max(0., dot(n, sun)) * smoothstep(-.05, .1, sun.y);
  c = mix(c, vec3(.03, .06, .08), sea * .5);
  c = mix(c, vec3(.02, .018, .017) * (.6 + speck), h.y * .88 * (1. - sea));
  // Rubble where houses stood.
  c = mix(c, vec3(.16, .145, .13) * (.4 + 1.1 * noise(vec3(p * 130., 9.))), h.x * .6 * (1. - sea));
  vec3 out_ = c * (sunTint * lamp * 1.5 + skyTint * .5 + vec3(.004));
  if (sea > .01) {
    vec3 look = normalize(vAt - cameraPosition), w = normalize(vec3((noise(vec3(p * 30., clock * .6)) - .5) * .14, 1., (noise(vec3(p * 30. + 40., clock * .5)) - .5) * .14)), r = reflect(look, w);
    out_ = mix(out_, out_ * .7 + skyTint * pow(1. - max(0., -look.y), 3.) * .5 + sunTint * pow(max(0., dot(r, sun)), 240.) * 3. * step(0., sun.y), sea);
  }
  // Street lamps and lit windows seen from above, as long as there is power.
  float live = (1. - h.x) * (1. - smoothstep(.02, .4, h.y)) * (1. - sea) * (1. - day), town = exp(-dot(p, p) / (2. * crowd * crowd));
  float built = smoothstep(.36, .6, noise(vec3(p * .22, 8.)) * .7 + noise(vec3(p * .8, 5.)) * .3 + town * .5), dots = (pow(noise(vec3(p * 42., 3.)), 5.) * 5. + pow(noise(vec3(p * 9., 6.)), 4.) * 1.2) * built;
  out_ += vec3(1., .56, .2) * live * (m.r * (.16 + .5 * pow(noise(vec3(p * 70., 2.)), 4.)) + dots * .22 * town * smoothstep(2., 9., far) + dots * .05 * town);
  // Open country burns less than streets do, and from far away only the glow of it is left.
  float streets_ = smoothstep(.36, .6, noise(vec3(p * .22, 8.)) * .7 + noise(vec3(p * .8, 5.)) * .3 + exp(-dot(p, p) / (2. * crowd * crowd)) * .5);
  float fire = h.z * (.12 + .88 * streets_) * smoothstep(60., 14., far) * smoothstep(.62, .84, noise(vec3(p * 5., 3.)) * .5 + noise(vec3(p * 26., clock * .3)) * .3 + noise(vec3(p * 80., clock * 1.1)) * .3) * (1. - sea);
  out_ += glowing(.55 + fire * 1.1) * fire * 1.6 + vec3(.5, .13, .025) * h.z * streets_ * smoothstep(10., 45., far) * (.25 + noise(vec3(p * .5, clock * .15))) * .5;
  for (int i = 0; i < ${DEEDS}; i++) {
    vec4 a = deedA[i], b = deedB[i]; float age = clock - a.z;
    if (a.w < .5 || a.w > 1.5 || age < 0.) continue;
    float d = distance(p, a.xy), r = age * b.w;
    // The hole, glowing at first.
    float hole = deedC[i].z * b.y * .62, in_ = smoothstep(hole, hole * .6, d * (1. + (noise(vec3(p / max(hole, .01) * 3., 1.)) - .5) * .3));
    out_ = mix(out_, vec3(.012, .01, .01) + glowing(1.7 * exp(-age / 9.) * (.5 + noise(vec3(p / max(hole, .01) * 9., 2.)))) , in_);
    // Light of the fireball on everything around, and the dust the shock drives along.
    out_ += c * vec3(1., .72, .45) * 30. * exp(-age * .75) / (1. + pow(d / (b.y * 1.6), 2.)) * step(age, 12.);
    float w = .06 + r * .05, edge = exp(-pow((d - r) / w, 2.)) * smoothstep(b.x * 2.4, b.x * .3, d);
    out_ = mix(out_, vec3(.62, .56, .5) * (sunTint * .7 * day + skyTint * .5 + .03), edge * .75);
  }
  color = vec4(air(out_, vAt, cameraPosition), 1.);
}`;

const HOUSE_V = /* glsl */ `
in vec4 own; // middle, height, chance
${SHARED}
out vec3 vAt, vHarm; out float vTop, vLuck, vHigh; out vec2 vFrom;
void main() {
  vec2 mid = own.xy; float tall = own.z, luck = own.w;
  float strong = mix(3.2, 8., luck) + smoothstep(.03, .16, tall) * 5.;
  vec3 h = harm(mid, strong);
  float broken = max(h.x, step(luck, ruin * 1.02 - .01));
  float shake = 0.;
  for (int i = 0; i < ${DEEDS}; i++) if (deedA[i].w > 1.5 && deedA[i].w < 2.5) { float t = clock - deedA[i].z; if (t > 0. && t < 10.) shake += sin(t * 31. + luck * 40.) * smoothstep(0., 1., t) * smoothstep(10., 7., t); }
  float left = mix(1., .07 + .16 * fract(luck * 17.), broken), y = position.y * tall * left;
  vec2 p = position.xz;
  // They lean over while they come down, away from where the blow came from.
  float fall = broken * (1. - broken) * 4.; vec2 away = normalize(mid - deedA[0].xy + vec2(.001));
  p += away * position.y * tall * fall * .5 + position.y * tall * shake * .05 * vec2(sin(luck * 30.), cos(luck * 30.));
  p = mix(p, mid + (p - mid) * (1.15 + .3 * fract(luck * 7.)), broken);
  vec3 at = vec3(p.x, ground(mid) + y - .004 * (1. - position.y), p.y);
  vAt = at; vHarm = vec3(broken, max(h.y, broken * .5), h.z); vTop = position.y * tall; vLuck = luck; vHigh = tall; vFrom = position.xz - mid;
  gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.);
}`;
const HOUSE_F = /* glsl */ `
in vec3 vAt, vHarm; in float vTop, vLuck, vHigh; in vec2 vFrom; out vec4 color;
${NOISE}${SHARED}
void main() {
  vec3 n = normalize(cross(dFdx(vAt), dFdy(vAt))), look = normalize(vAt - cameraPosition); if (dot(n, look) > 0.) n = -n;
  float roof = smoothstep(.6, .8, n.y), far = distance(vAt, cameraPosition), a = fract(vLuck * 91.), b = fract(vLuck * 37.);
  vec3 wall = mix(mix(vec3(.46, .42, .36), vec3(.36, .22, .16), step(.72, a)), vec3(.42, .43, .45), step(.86, a) + smoothstep(.04, .09, vHigh)) * (.75 + .5 * b);
  vec3 top = mix(mix(vec3(.3, .29, .28), vec3(.36, .17, .1), step(.62, b) * step(vHigh, .02)), vec3(.44, .43, .41), step(.8, a)) * (.8 + .35 * a);
  float glassy = smoothstep(.06, .12, vHigh) * step(.35, b);
  // Windows: rows by floor, columns along the wall.
  float along = dot(vFrom, normalize(vec2(-n.z, n.x) + 1e-5)) * 1000., up = vTop * 1000.;
  vec2 w = vec2(along / 3.4, up / 3.3), f = fract(w); float pane = step(.24, f.x) * step(f.x, .78) * step(.3, f.y) * step(f.y, .84) * (1. - roof), near = smoothstep(2.6, .7, far);
  pane *= 1. - vHarm.x; float pick = grain(vec3(floor(w), vLuck * 50.));
  vec3 c = mix(wall, top, roof);
  c = mix(c, mix(vec3(.05, .07, .09), vec3(.12, .17, .22), glassy), mix(.32 * (1. - roof), pane, near) * mix(.75, 1., glassy));
  c = mix(c, vec3(.05, .042, .038) * (.5 + noise(vAt * 160.)), vHarm.y * .82);
  c = mix(c, vec3(.17, .155, .14) * (.35 + noise(vAt * 220.)), vHarm.x * .7);
  float lamp = max(0., dot(n, sun)) * smoothstep(-.05, .1, sun.y), shade = .55 + .45 * smoothstep(0., .02, vTop + roof);
  vec3 out_ = c * (sunTint * lamp * 1.55 + skyTint * (.42 + .3 * max(0., n.y)) * shade + vec3(.003));
  out_ += (1. - roof) * glassy * skyTint * pow(1. - abs(dot(n, look)), 3.) * .5 * (1. - vHarm.x);
  float live = (1. - day) * (1. - vHarm.x) * (1. - smoothstep(.05, .4, vHarm.y));
  out_ += mix(vec3(1., .66, .3), vec3(.8, .9, 1.), step(.8, pick)) * live * (1. - roof) * mix(.035 + .3 * pow(fract(vLuck * 71.), 5.), pane * step(.52, pick) * (.3 + .7 * grain(vec3(floor(w), 3.))), near) * 1.1;
  float fire = vHarm.z * step(.66, fract(vLuck * 53.)) * smoothstep(.45, .85, noise(vec3(vAt * 60.) + vec3(0., -clock * .9, 0.)) + .15 * vLuck);
  out_ += glowing(.6 + fire) * fire * 1.8;
  for (int i = 0; i < ${DEEDS}; i++) {
    vec4 A = deedA[i], B = deedB[i]; float age = clock - A.z; if (A.w < .5 || A.w > 1.5 || age < 0. || age > 12.) continue;
    vec3 to = vec3(A.x, B.y, A.y) - vAt; float d = length(to);
    out_ += c * vec3(1., .72, .45) * 34. * exp(-age * .75) / (1. + pow(d / (B.y * 1.6), 2.)) * (.25 + max(0., dot(n, to / d)));
  }
  color = vec4(air(out_, vAt, cameraPosition), 1.);
}`;

const SKY_F = /* glsl */ `
in vec3 vP; out vec4 color; uniform vec3 sun, sunTint, skyTint; uniform float day, high;
${NOISE}
void main() {
  vec3 d = normalize(vP); float up = max(0., d.y), thin = exp(-high / 14.);
  vec3 c = mix(skyTint * vec3(.95, 1., 1.08), skyTint * vec3(.28, .46, .95), pow(up, .5)) * mix(.12, 1., thin);
  c = mix(c, skyTint * 1.05 + sunTint * .12, exp(-abs(d.y) * mix(30., 7., thin)) * .8);
  float s = max(0., dot(d, sun)); c += sunTint * (pow(s, 900.) * 14. + pow(s, 24.) * .18 + pow(s, 4.) * .08) * smoothstep(-.12, .02, sun.y);
  c += vec3(.9, .95, 1.) * step(.9965, grain(floor(d * 190.))) * smoothstep(.34, .1, length(fract(d * 190.) - .5)) * (1. - day) * smoothstep(.02, .3, d.y) * .7;
  float cl = smoothstep(.52, .78, cloud(vec3(d.xz / (up + .12) * .55, 2.))) * smoothstep(.03, .25, up) * thin;
  c = mix(c, sunTint * .5 * day + skyTint * .75, cl * .55);
  color = vec4(c, 1.);
}`;

/* The mushroom. All lengths are shares of its final height. */
const CLOUD_F = /* glsl */ `
in vec3 vP; out vec4 color; uniform vec3 foot, sun, sunTint, skyTint; uniform float tall, age, ball, day, dirt;
${NOISE}
float rise, wide, thick, stem;
float dens(vec3 q) {
  float r = length(q.xz), a = atan(q.z, q.x);
  float t = clock_;
  vec2 k = vec2(r - wide * .52, q.y - rise) / vec2(wide * .5, thick);
  float roll = atan(k.y, k.x), ring = length(k);
  // The cap turns inside out: down on the outside, up in the middle.
  vec3 s = q * 8.5 + vec3(cos(a), 0., sin(a)) * sin(t * .22 + roll) * .5 + vec3(0., -t * .16, 0.);
  float puff = noise(s) * .5 + noise(s * 2.3 + 7.) * .3 + noise(s * 5.1) * .2;
  float cap = smoothstep(1.12, .55, ring + (puff - .5) * 1.25);
  cap = max(cap, smoothstep(1., .5, length(vec2(r / (wide * .62), (q.y - rise - thick * .2) / (thick * .95))) + (puff - .5) * 1.1));
  float body = noise(vec3(q.xz * 13., q.y * 7. - t * .35)) * .6 + noise(vec3(q.xz * 34., q.y * 20. - t * .8)) * .4;
  float w = stem * (1. + 1.7 * smoothstep(.22, 0., q.y) + .5 * smoothstep(rise - .2, rise, q.y));
  float leg = smoothstep(1.15, .5, r / w + (body - .5) * 1.1) * step(q.y, rise) * smoothstep(-.01, .02, q.y);
  float skirt = smoothstep(1., .4, r / (wide * .85 + .02) + (body - .5) * .9) * smoothstep(.085 * (.5 + body), .01, q.y) * .7 * dirt * exp(-age / 9.);
  return max(cap, max(leg, skirt));
}
void main() {
  vec3 o = (cameraPosition - foot) / tall, d = normalize(vP - cameraPosition);
  float grow = 1. - exp(-age / 6.5);
  rise = .74 * grow + .02; wide = .06 + .34 * (1. - exp(-age / 9.)) + age * .0009; thick = .03 + .125 * grow; stem = .02 + .036 * grow;
  vec2 hit = meets(o - vec3(0., .5, 0.), d, .72); if (hit.y < 0.) discard;
  float a = max(0., hit.x), z = hit.y; if (d.y < 0.) z = min(z, -(o.y + .004) / d.y); if (z <= a) discard;
  const int N = STEPS; float go = (z - a) / float(N), t = a + go * grain(vec3(gl_FragCoord.xy, 1.)), clear = 1.; vec3 c = vec3(0.);
  float hot = exp(-age / 5.), old = smoothstep(80., 45., age);
  for (int i = 0; i < N; i++, t += go) {
    vec3 q = o + d * t; float k = dens(q) * smoothstep(.02, .3, t); if (k < .02) continue; // Thin around the eye, or being in it would show nothing.
    float s = dens(q + sun * .045), lit = exp(-s * 2.1) * (.55 + .45 * smoothstep(0., .8, q.y));
    float r = length(vec3(q.x, (q.y - rise) * 1.4, q.z)), heart = hot * smoothstep(wide * 1.1, 0., r) + hot * .35 * smoothstep(stem * 2., 0., length(q.xz)) * step(q.y, rise);
    vec3 tone = mix(vec3(.46, .38, .31), vec3(.86, .82, .78), smoothstep(.1, .7, q.y)) * mix(vec3(1.), vec3(.55, .42, .36), dirt * .6 * smoothstep(.35, 0., q.y));
    vec3 l = tone * (sunTint * lit * 1.25 * smoothstep(-.1, .1, sun.y) + skyTint * .42 + .006) + vec3(.42, .13, .035) * exp(-age / 34.) * smoothstep(.75, 0., q.y) * (1. - day) * .5 + glowing(heart * 2.1) * heart * 3.4 * (.5 + k);
    float x = 1. - exp(-k * go * 46.); c += l * x * clear; clear *= 1. - x; if (clear < .02) break;
  }
  // From inside the stem there would be nothing but fog to see.
  float inside = step(o.y, rise) * (1. - smoothstep(1., 2.4, length(o.xz) / max(stem * 2.7, .005)));
  old *= 1. - inside * .92;
  float al = (1. - clear) * old; color = vec4(c * old, al);
}`;

const TWIST_F = /* glsl */ `
in vec3 vP; out vec4 color; uniform vec3 foot, sun, sunTint, skyTint; uniform float age, day;
${NOISE}
void main() {
  vec3 o = cameraPosition - foot, d = normalize(vP - cameraPosition); const float H = 1.5;
  float a = 0., z = 60.; vec2 q0 = o.xz, q1 = d.xz; float A = dot(q1, q1), B = dot(q0, q1), C = dot(q0, q0) - .5, D = B * B - A * C; if (D < 0.) discard; D = sqrt(D); a = max(0., (-B - D) / A); z = (-B + D) / A;
  float y0 = -o.y / d.y, y1 = (H - o.y) / d.y; a = max(a, min(y0, y1)); z = min(z, max(y0, y1)); if (z <= a) discard;
  float go = (z - a) / 44., t = a + go * grain(vec3(gl_FragCoord.xy, 2.)), clear = 1.; vec3 c = vec3(0.);
  for (int i = 0; i < 44; i++, t += go) {
    vec3 q = o + d * t; float h = q.y / H; q.xz -= vec2(sin(h * 3. + age * .7), cos(h * 2.3 + age * .5)) * .1 * h;
    float r = length(q.xz), w = .05 + .3 * pow(h, 1.7) , an = atan(q.z, q.x) + age * 5. - h * 6.;
    float n = noise(vec3(cos(an) * 3., sin(an) * 3., h * 9. - age * 1.4)) * .6 + noise(vec3(cos(an) * 8., sin(an) * 8., h * 24.)) * .4;
    float k = smoothstep(1.2, .55, r / w + (n - .5) * .8) + smoothstep(.3, .05, r) * smoothstep(.12, 0., h) * n * 1.2; if (k < .02) continue;
    vec3 l = mix(vec3(.2, .17, .14), vec3(.42, .41, .4), h) * (sunTint * .5 * day + skyTint * .55 + .02) * (.5 + n);
    float x = 1. - exp(-k * go * 26.); c += l * x * clear; clear *= 1. - x;
  }
  float on = smoothstep(0., 1.5, age); color = vec4(c * on, (1. - clear) * on);
}`;
const BOX_V = /* glsl */ `out vec3 vP; void main() { vec4 p = modelMatrix * vec4(position, 1.); vP = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }`;

/** A disc of ground: fine in the middle and coarse at the horizon. */
function disc(): THREE.BufferGeometry {
  const rings = quality.phone ? 120 : 200, parts = quality.phone ? 120 : 200, pos = [0, 0, 0], index: number[] = [];
  for (let i = 1; i <= rings; i++) { const t = i / rings, r = 14 * t + 286 * t ** 7; for (let j = 0; j < parts; j++) { const a = (j / parts) * Math.PI * 2; pos.push(Math.cos(a) * r, 0, Math.sin(a) * r); } }
  for (let j = 0; j < parts; j++) index.push(0, 1 + ((j + 1) % parts), 1 + j);
  for (let i = 1; i < rings; i++) for (let j = 0; j < parts; j++) { const a = 1 + (i - 1) * parts + j, b = 1 + (i - 1) * parts + ((j + 1) % parts), c = a + parts, d = b + parts; index.push(a, b, c, b, d, c); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(index); return g;
}
const veil = { transparent: true, depthWrite: false, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor } as const;

export class CityScene {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(46, 1, 0.01, 1200);
  target = new THREE.Vector3(0, 0, 0); want = new THREE.Vector3(0, 0, 0);
  yaw = 0.5; pitch = 0.5; dist = 40; wantYaw = 0.5; wantPitch = 0.5; wantDist = 7;
  shake = 0; glare = 0; private lift = 0; hour = 15; private shown = 15;
  private u: Record<string, THREE.IUniform>;
  private houses: THREE.Mesh; private water: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; private skyLook: THREE.ShaderMaterial;
  private clouds: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[] = []; private balls: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[] = [];
  private twist: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; private bomb: THREE.Mesh; private ship: THREE.Mesh; private beam: THREE.Mesh;
  floodLevel = -1; private water_ = -1;
  readonly plumes: Plumes;
  /** What has been thrown up already, by deed. */
  private sent = new Map<string, { burst: boolean; smoke: number; dust: number }>();
  private lastClock = 0;

  constructor(readonly land: Land, crowd: number, ruin: number) {
    const v4 = () => Array.from({ length: DEEDS }, () => new THREE.Vector4()), l = land.levels;
    this.u = {
      ...uniforms(), clock: { value: 0 }, day: { value: 1 }, ruin: { value: ruin }, sun: { value: new THREE.Vector3(0, 1, 0) }, sunTint: { value: new THREE.Vector3(1, 1, 1) }, skyTint: { value: new THREE.Vector3(0.4, 0.6, 1) },
      deedA: { value: v4() }, deedB: { value: v4() }, deedC: { value: v4() }, relief: { value: land.relief }, reliefAt: { value: land.reliefAt },
      pic0: { value: l[0].texture }, pic1: { value: l[1].texture }, pic2: { value: l[2].texture }, pic3: { value: l[3].texture }, picAt: { value: l.map((o) => o.at) }, mask: { value: land.mask }, maskAt: { value: land.maskAt },
      crowd: { value: crowd }, seaside: { value: land.base < 0.3 ? 1 : 0 }, base: { value: land.base }, gain: { value: land.gain },
    };
    const look = (vertexShader: string, fragmentShader: string, more: THREE.ShaderMaterialParameters = {}, own: Record<string, THREE.IUniform> = {}) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader, fragmentShader, uniforms: { ...this.u, ...own }, ...more, defines: { ...defines(), ...more.defines } });
    const ground = new THREE.Mesh(disc(), look(GROUND_V, GROUND_F));
    this.houses = new THREE.Mesh(land.houses, look(HOUSE_V, HOUSE_F, { side: THREE.DoubleSide }));
    this.skyLook = look(`out vec3 vP; void main() { vP = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.); gl_Position = p.xyww; }`, SKY_F, { side: THREE.BackSide, depthWrite: false }, { high: { value: 0 } });
    const sky = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), this.skyLook); sky.renderOrder = -5;
    this.water = new THREE.Mesh(new THREE.PlaneGeometry(120, 120, 60, 60).rotateX(-Math.PI / 2), look(`${SHARED}\nout vec3 vAt; uniform float level; void main() { vec3 p = position; p.y = level - dot(p.xz, p.xz) / 12742.; vAt = p; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`, /* glsl */ `
in vec3 vAt; out vec4 color; uniform float level;
${NOISE}${SHARED}
void main() {
  vec2 p = vAt.xz; vec3 look = normalize(vAt - cameraPosition), n = normalize(vec3((noise(vec3(p * 34. + clock * .3, clock * .5)) - .5) * .2, 1., (noise(vec3(p * 34. + 50., clock * .45)) - .5) * .2)), r = reflect(look, n);
  float deep = clamp((vAt.y - ground(p)) * 60., 0., 1.), foam = smoothstep(.06, 0., deep) * noise(vec3(p * 60., clock));
  vec3 c = mix(vec3(.2, .16, .11), vec3(.055, .07, .07), deep) * (sunTint * .8 * max(0., sun.y) + skyTint * .6) + skyTint * pow(1. - max(0., -look.y), 4.) * .5 + sunTint * pow(max(0., dot(r, sun)), 200.) * 2.5 * step(0., sun.y) + foam * .4 * (skyTint + sunTint * day);
  color = vec4(air(c, vAt, cameraPosition), mix(.55, .94, deep) * smoothstep(60., 40., length(p)));
}`, { transparent: true, depthWrite: false }, { level: { value: -1 } }));
    this.water.visible = false; this.water.renderOrder = 1;
    this.scene.add(sky, ground, this.houses, this.water);
    for (const o of [ground, this.houses, sky, this.water]) o.frustumCulled = false;
    const box = new THREE.SphereGeometry(1, 20, 14), steps = quality.octaves < 3 ? 20 : quality.phone ? 34 : 64;
    for (let i = 0; i < CLOUDS; i++) {
      const m = new THREE.Mesh(box, look(BOX_V, CLOUD_F.replaceAll('clock_', 'age'), { ...veil, side: THREE.BackSide, depthTest: false, defines: { STEPS: steps } }, { foot: { value: new THREE.Vector3() }, tall: { value: 1 }, age: { value: 0 }, ball: { value: 0 }, dirt: { value: 1 } }));
      m.visible = false; m.frustumCulled = false; m.renderOrder = 3; this.clouds.push(m); this.scene.add(m);
      const b = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), look(`out vec3 vP, vN, vV; void main() { vP = position; vec4 p = modelMatrix * vec4(position, 1.); vN = normalize(mat3(modelMatrix) * position); vV = normalize(cameraPosition - p.xyz); gl_Position = projectionMatrix * viewMatrix * p; }`, `in vec3 vP, vN, vV; out vec4 color; uniform float age; ${NOISE} void main() { float v = max(0., dot(normalize(vN), vV)), n = ridges(vP * 3. + age * .3) * .6 + cloud(vP * 7. - age * .5) * .7; float heat = mix(2.6, .55, smoothstep(0., 4.5, age)) * (.62 + .6 * n); float al = smoothstep(0., .5, v) * smoothstep(4.6, 2., age); color = vec4(glowing(heat) * (1. + 5. * exp(-age * 2.2)) * al, al); }`, { ...veil }, { age: { value: 0 } }));
      b.visible = false; b.renderOrder = 4; b.frustumCulled = false; this.balls.push(b); this.scene.add(b);
    }
    this.twist = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.72, 1.5, 24).translate(0, 0.75, 0), look(BOX_V, TWIST_F, { ...veil, side: THREE.BackSide, depthTest: false }, { foot: { value: new THREE.Vector3() }, age: { value: 0 } }));
    this.twist.visible = false; this.twist.frustumCulled = false; this.twist.renderOrder = 3;
    const metal = look(`out vec3 vN, vV; void main() { vN = normalize(mat3(modelMatrix) * normal); vec4 p = modelMatrix * vec4(position, 1.); vV = normalize(cameraPosition - p.xyz); gl_Position = projectionMatrix * viewMatrix * p; }`, `in vec3 vN, vV; out vec4 color; uniform vec3 sun, sunTint, skyTint; void main() { vec3 n = normalize(vN); color = vec4(vec3(.22, .24, .23) * (sunTint * max(0., dot(n, sun)) * 1.5 + skyTint * .6) + pow(max(0., dot(reflect(-vV, n), sun)), 30.) * sunTint, 1.); }`);
    this.bomb = new THREE.Mesh(new THREE.CapsuleGeometry(0.35, 1.2, 6, 14), metal);
    const line = [[0, -0.05], [0.5, -0.06], [0.95, -0.02], [1, 0.02], [0.8, 0.07], [0.45, 0.11], [0.2, 0.16], [0, 0.17]].map(([x, y]) => new THREE.Vector2(x, y));
    this.ship = new THREE.Mesh(new THREE.LatheGeometry(line, 64), look(`out vec3 vP, vN; void main() { vP = position; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.); }`, `in vec3 vP, vN; out vec4 color; uniform vec3 sun, sunTint, skyTint; uniform float clock; ${NOISE} void main() { float r = length(vP.xz), a = atan(vP.z, vP.x), pl = step(.05, fract(a * 9.55)) * step(.06, fract(r * 9.)), g = grain(vec3(floor(a * 30.), floor(r * 40.), 1.)); vec3 c = vec3(.1, .11, .12) * (.6 + .5 * pl) * (.8 + .4 * g) * (sunTint * max(0., dot(normalize(vN), sun)) + skyTint * .7 + .02); if (vP.y < .0) c += vec3(.3, 1.4, .9) * (step(.93, g) * .5 + smoothstep(.17, .05, r) * (1.5 + sin(clock * 6.) * .5)); color = vec4(c, 1.); }`, { side: THREE.DoubleSide }));
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 24, 1, true).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 5, 3.2), transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false }));
    for (const o of [this.bomb, this.ship, this.beam]) { o.visible = false; o.frustumCulled = false; this.scene.add(o); }
    this.scene.add(this.twist);
    this.plumes = new Plumes(this.u);
    this.scene.add(this.plumes.soft, this.plumes.glow);
    this.sunAt(15);
  }

  /** Light for an hour of the day. */
  private sunAt(hour: number): void {
    const a = ((hour - 12) / 24) * Math.PI * 2, y = Math.cos(a), s = new THREE.Vector3(-Math.sin(a), y * 0.82 + 0.02, 0.42).normalize(), day = THREE.MathUtils.smoothstep(s.y, -0.12, 0.22), low = 1 - THREE.MathUtils.smoothstep(s.y, 0.02, 0.42);
    (this.u.sun.value as THREE.Vector3).copy(s); this.u.day.value = day;
    (this.u.sunTint.value as THREE.Vector3).set(1.15, 1.08 - low * 0.5, 0.98 - low * 0.78).multiplyScalar(THREE.MathUtils.smoothstep(s.y, -0.03, 0.12));
    (this.u.skyTint.value as THREE.Vector3).set(0.012 + day * (0.36 + low * 0.22), 0.016 + day * (0.5 - low * 0.12), 0.032 + day * (0.74 - low * 0.32));
  }

  private rayTo(x: number, y: number, screen: [number, number]): THREE.Ray {
    const v = new THREE.Vector3((x / screen[0]) * 2 - 1, 1 - (y / screen[1]) * 2, 0.5).unproject(this.camera).sub(this.camera.position).normalize();
    return new THREE.Ray(this.camera.position.clone(), v);
  }
  heightAt(x: number, z: number): number { const r = this.land.reliefAt, u = (x - r.x) / r.z, v = (z - r.y) / r.z, e = Math.min(u, 1 - u, v, 1 - v); return (this.land.height(x, z) - this.land.base) * THREE.MathUtils.smoothstep(e, 0, 0.12) - (x * x + z * z) / 12742; }
  /** The place on the ground under a point of the screen. */
  pick(x: number, y: number, screen: [number, number]): { x: number; z: number } | null {
    const r = this.rayTo(x, y, screen); let t = 0;
    for (let i = 0; i < 160 && t < 400; i++) { const p = r.at(t, new THREE.Vector3()), up = p.y - this.heightAt(p.x, p.z); if (up < 0.002 + t * 0.0004) return Math.hypot(p.x, p.z) < 200 ? { x: p.x, z: p.z } : null; t += Math.max(0.004, up * 0.6); }
    return null;
  }
  project(x: number, z: number, screen: [number, number], up = 0): { x: number; y: number; far: number } | null {
    const p = new THREE.Vector3(x, this.heightAt(x, z) + up, z), far = p.distanceTo(this.camera.position); p.project(this.camera);
    return p.z > 1 || p.z < -1 ? null : { x: ((p.x + 1) / 2) * screen[0], y: ((1 - p.y) / 2) * screen[1], far };
  }

  resize(w: number, h: number): void { this.camera.aspect = w / h; this.camera.fov = w < h ? 58 : 46; this.camera.setViewOffset(w, h, 0, h < 480 ? h * 0.1 : h * 0.06, w, h); this.camera.updateProjectionMatrix(); }

  /** Sets everything to a moment. `real` is only for the camera. */
  frame(clock: number, deeds: Deed[], falling: { x: number; z: number; share: number; size: number; ship: boolean } | null, real: number): void {
    const ease = 1 - Math.exp(-real * 6), slow = 1 - Math.exp(-real * 2.2);
    this.wantPitch = THREE.MathUtils.clamp(this.wantPitch, 0.06, 1.52); this.wantDist = THREE.MathUtils.clamp(this.wantDist, 0.35, 260);
    const off = Math.hypot(this.want.x, this.want.z); if (off > 40) this.want.multiplyScalar(40 / off);
    this.yaw += (this.wantYaw - this.yaw) * ease; this.pitch += (this.wantPitch - this.pitch) * ease; this.dist *= (this.wantDist / this.dist) ** (Math.abs(Math.log(this.wantDist / this.dist)) > 0.6 ? slow : ease); this.target.lerp(this.want, ease);
    // While a cloud climbs the view goes up with it.
    const cloud = deeds.findLast((d) => d.kind === 'blast' && clock - d.time < 24), top = cloud ? reach(cloud.kt).cloud * (1 - Math.exp(-(clock - cloud.time) / 5)) : 0;
    this.lift += (Math.min(top * 0.42, this.dist * 0.36) - this.lift) * slow;
    this.target.y = this.heightAt(this.target.x, this.target.z) + this.lift;
    this.shake = Math.max(0, this.shake - real * 0.7); this.glare = Math.max(0, this.glare - real * 0.9);
    const c = Math.cos(this.pitch), p = this.camera.position.set(Math.sin(this.yaw) * c, Math.sin(this.pitch), Math.cos(this.yaw) * c).multiplyScalar(this.dist).add(this.target), t = performance.now() / 1000, k = this.shake ** 2 * 0.012;
    p.y = Math.max(p.y, this.heightAt(p.x, p.z) + 0.03);
    this.camera.near = Math.max(0.004, this.dist * 0.02); this.camera.updateProjectionMatrix(); this.camera.lookAt(this.target); this.camera.rotateX(Math.sin(t * 43) * k); this.camera.rotateY(Math.sin(t * 37 + 2) * k); this.camera.updateMatrixWorld();
    this.shown += (((this.hour - this.shown + 36) % 24) - 12) * slow; this.sunAt((this.shown + 24) % 24);
    this.u.clock.value = clock; this.skyLook.uniforms.high.value = p.y;
    for (let i = 0; i < DEEDS; i++) {
      const d = deeds[deeds.length - 1 - i], a = (this.u.deedA.value as THREE.Vector4[])[i]; if (!d) { a.w = 0; continue; }
      const r = reach(Math.max(d.kt, 0.01));
      a.set(d.x, d.z, d.time, d.kind === 'blast' ? 1 : d.kind === 'quake' ? 2 : 3); (this.u.deedB.value as THREE.Vector4[])[i].set(Math.cbrt(d.kt), r.fireball, r.burns, shockSpeed(d.kt)); (this.u.deedC.value as THREE.Vector4[])[i].set(d.dx ?? 1, d.dz ?? 0, d.hole ? 1 : 0, 0);
    }
    this.emit(clock, deeds);
    const blasts = deeds.filter((d) => d.kind === 'blast' && clock >= d.time && clock - d.time < 80).slice(-CLOUDS);
    this.clouds.forEach((m, i) => {
      const d = blasts[i], b = this.balls[i]; m.visible = b.visible = !!d; if (!d) return;
      const r = reach(d.kt), age = clock - d.time, y = this.heightAt(d.x, d.z), u = m.material.uniforms;
      u.foot.value.set(d.x, y, d.z); u.tall.value = r.cloud; u.age.value = age; u.dirt.value = d.hole ? 1 : 0.75; m.position.set(d.x, y + r.cloud / 2, d.z); m.scale.setScalar(r.cloud * 0.74); m.visible = age > 0.5;
      // Seen from close by the ball would fill everything at its true size only for the largest ones.
      const size = Math.max(r.fireball, r.cloud * 0.02) * Math.min(1, 0.3 + age * 1.6), up = r.cloud * 0.76 * (1 - Math.exp(-age / 6.5));
      b.visible = age < 4.6; b.position.set(d.x, y + Math.max(size * 0.6, up), d.z); b.scale.setScalar(size * (1 + age * 0.22)); b.material.uniforms.age.value = age;
    });
    const storm = deeds.filter((d) => d.kind === 'twister' && clock >= d.time && (clock - d.time) * 0.42 < TWISTER.long + 1).at(-1);
    this.twist.visible = !!storm;
    if (storm) { const on = Math.min(TWISTER.long, (clock - storm.time) * 0.42), x = storm.x + (storm.dx ?? 1) * on, z = storm.z + (storm.dz ?? 0) * on; this.twist.position.set(x, this.heightAt(x, z), z); this.twist.material.uniforms.foot.value.copy(this.twist.position); this.twist.material.uniforms.age.value = clock - storm.time; }
    this.water_ += (this.floodLevel - this.water_) * slow * 0.6; this.water.visible = this.floodLevel > -0.5; this.water.material.uniforms.level.value = this.water_;
    this.bomb.visible = !!falling && !falling.ship; this.ship.visible = !!falling?.ship; this.beam.visible = !!falling?.ship && falling.share > 0.62;
    if (falling) {
      const y = this.heightAt(falling.x, falling.z);
      if (falling.ship) { const s = falling.size, at = 1 - (1 - Math.min(1, falling.share / 0.55)) ** 3; this.ship.scale.setScalar(s); this.ship.position.set(falling.x + (1 - at) * s * 7, y + s * 0.55 + (1 - at) * s, falling.z); this.beam.position.set(falling.x, y, falling.z); const w = s * 0.05 * (1 + 2 * Math.max(0, falling.share - 0.62)); this.beam.scale.set(w, s * 0.5, w); }
      else { const up = this.dist * 0.75 * (1 - falling.share ** 1.6) + 0.02; this.bomb.position.set(falling.x + up * 0.12, y + up, falling.z); this.bomb.scale.setScalar(this.dist * 0.013); this.bomb.rotation.set(0, 0, -0.12); }
    }
  }

  /** Everything a deed throws into the air, sent off a little at a time. */
  private emit(clock: number, deeds: Deed[]): void {
    const P = this.plumes, rnd = Math.random, dt = Math.min(0.25, Math.max(0, clock - this.lastClock)), phone = quality.phone ? 0.4 : 1;
    if (clock < this.lastClock - 1) { this.sent.clear(); P.clear(); }
    this.lastClock = clock;
    for (const d of deeds) {
      const key = `${d.id}${d.time}`, age = clock - d.time;
      if (age < 0) continue;
      let s = this.sent.get(key);
      if (!s) { s = { burst: age > 3, smoke: 0, dust: 0 }; this.sent.set(key, s); }
      const y = this.heightAt(d.x, d.z);
      if (d.kind === 'blast') {
        const r = reach(Math.max(d.kt, 0.01)), big = Math.cbrt(d.kt), ball = r.fireball;
        if (!s.burst) {
          s.burst = true;
          // Sparks and broken pieces out of the fireball.
          for (let i = 0; i < 500 * phone; i++) { const a = rnd() * 6.283, up = rnd(), fast = ball * (0.5 + rnd() * 2.2); P.add(rnd() < 0.55 ? SPARK : EMBER, d.x, y + ball * 0.4, d.z, Math.cos(a) * fast * (1 - up * 0.6), fast * (0.3 + up), Math.sin(a) * fast * (1 - up * 0.6), clock, 1.2 + rnd() * 2.2, ball * 0.04, ball * 0.015); }
          for (let i = 0; i < 260 * phone; i++) { const a = rnd() * 6.283, fast = 0.02 + rnd() * 0.06 * Math.min(4, big); P.add(DEBRIS, d.x + Math.cos(a) * ball * 0.3, y, d.z + Math.sin(a) * ball * 0.3, Math.cos(a) * fast, 0.03 + rnd() * 0.07 * Math.min(3, big), Math.sin(a) * fast, clock, 4 + rnd() * 4, 0.004 + rnd() * 0.01 * Math.min(4, big), 0.004); }
        }
        // The wall of dust rides the shock outwards, low over the roofs.
        const speed = shockSpeed(d.kt), front = age * speed, out = r.houses * 1.6;
        while (s.dust < Math.min(front, out) && age < 30) {
          const at = s.dust, n = Math.ceil(40 * phone * (0.4 + at / out));
          for (let i = 0; i < n; i++) { const a = rnd() * 6.283, rr = at + (rnd() - 0.5) * 0.08; P.add(DUST, d.x + Math.cos(a) * rr, this.heightAt(d.x + Math.cos(a) * rr, d.z + Math.sin(a) * rr) + 0.01, d.z + Math.sin(a) * rr, Math.cos(a) * speed * 0.35, 0.004 + rnd() * 0.01, Math.sin(a) * speed * 0.35, d.time + at / speed, 5 + rnd() * 5, 0.05 + at * 0.03, 0.2 + at * 0.06); }
          s.dust += Math.max(0.05, out / 30);
        }
        // Burning streets send up columns of smoke for a long time.
        const burning = Math.exp(-age / 55) * THREE.MathUtils.smoothstep(age, 1, 4);
        s.smoke += dt * burning * 26 * phone * Math.min(2.5, 0.6 + r.burns / 4);
        for (; s.smoke >= 1; s.smoke--) {
          const a = rnd() * 6.283, rr = r.burns * Math.sqrt(rnd()) * 0.95, x = d.x + Math.cos(a) * rr, z = d.z + Math.sin(a) * rr, size = 0.03 + rnd() * 0.05;
          P.add(SMOKE, x, this.heightAt(x, z) + 0.01, z, (rnd() - 0.5) * 0.003, 0.012 + rnd() * 0.02, (rnd() - 0.5) * 0.003, clock, 14 + rnd() * 16, size, size * 6);
          if (rnd() < 0.35) P.add(EMBER, x, this.heightAt(x, z) + 0.02, z, (rnd() - 0.5) * 0.01, 0.02 + rnd() * 0.03, (rnd() - 0.5) * 0.01, clock, 2 + rnd() * 2, 0.006, 0.003);
        }
      } else if (d.kind === 'quake') {
        if (age < 9) { s.dust += dt * 80 * phone; for (; s.dust >= 1; s.dust--) { const a = rnd() * 6.283, rr = 14 * Math.sqrt(rnd()), x = d.x + Math.cos(a) * rr, z = d.z + Math.sin(a) * rr; P.add(DUST, x, this.heightAt(x, z), z, 0, 0.006, 0, clock, 6 + rnd() * 5, 0.02, 0.18); } }
      } else if (d.kind === 'twister') {
        const on = Math.min(TWISTER.long, age * 0.42);
        if (age * 0.42 < TWISTER.long + 1) { s.dust += dt * 45 * phone; for (; s.dust >= 1; s.dust--) { const a = rnd() * 6.283, x = d.x + (d.dx ?? 1) * on + Math.cos(a) * 0.1, z = d.z + (d.dz ?? 0) * on + Math.sin(a) * 0.1, chunk = rnd() < 0.45; P.add(chunk ? DEBRIS : DUST, x, this.heightAt(x, z), z, -Math.sin(a) * 0.1, 0.04 + rnd() * 0.08, Math.cos(a) * 0.1, clock, 1.5 + rnd() * 2, chunk ? 0.003 + rnd() * 0.006 : 0.012, chunk ? 0.003 : 0.04); } }
      }
    }
    P.update();
  }

  dispose(): void { this.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); for (const x of [m.material].flat()) x.dispose(); } }); this.plumes.dispose(); forget(this.land); }
}
