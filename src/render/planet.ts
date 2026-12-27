import * as THREE from 'three';
import { defines, NOISE, uniforms } from './glsl';

/** How far a height pushes the ground, as a share of the radius. Mountains stay low, holes go down to half way. */
export const LIFT = /* glsl */ `float lift(float h) { return h > -.4 ? h * .05 : -.02 + (h + .4) * .12; }`;
export const lift = (h: number) => (h > -0.4 ? h * 0.05 : -0.02 + (h + 0.4) * 0.12);
export const CHUNKS = 48;

/** A cube blown up to a ball: even triangles and no poles. */
export function ball(n: number): THREE.BufferGeometry {
  const pos: number[] = [], index: number[] = [];
  const faces: [number, number, number][] = [[0, 1, 2], [1, 2, 0], [2, 0, 1]];
  for (const [u, v, w] of faces) for (const side of [1, -1]) {
    const from = pos.length / 3;
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      const p = [0, 0, 0];
      p[u] = Math.tan(((i / n) * 2 - 1) * (Math.PI / 4)); p[v] = Math.tan(((j / n) * 2 - 1) * (Math.PI / 4)); p[w] = side;
      const l = Math.hypot(...p);
      pos.push(p[0] / l, p[1] / l, p[2] / l);
    }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const a = from + j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1;
      index.push(...(side > 0 ? [a, b, d, a, d, c] : [a, d, b, a, c, d]));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1.2);
  return g;
}

export const lightUniforms = () => ({
  eye: { value: new THREE.Vector3() }, sun: { value: [new THREE.Vector3(1, 0, 0), new THREE.Vector3(1, 0, 0)] }, glow: { value: [new THREE.Vector3(1, 1, 1), new THREE.Vector3()] },
  shade: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] }, ring: { value: 0 }, pixel: { value: 0.001 },
});
export type LightUniforms = ReturnType<typeof lightUniforms>;

/** Light and shadow, all in the frame of the body, where its radius is 1. */
export const LIGHT = /* glsl */ `
uniform vec3 sun[2], glow[2];
uniform vec4 shade[3];
uniform float ring, pixel;
float ringDense(float far) {
  float a = noise(vec3(far * 9., 5., 0.)), b = noise(vec3(far * 43., 9., 0.)), c = noise(vec3(far * 170., 3., 0.));
  float k = clamp(.2 + a * .5 + (b - .5) * .9 + (c - .5) * .6, 0., 1.);
  return k * smoothstep(1.36, 1.44, far) * smoothstep(2.3, 2.24, far) * (1. - .95 * smoothstep(.034, .024, abs(far - 1.87)));
}
/* How much of a star is seen from p: other bodies and the ring get in the way. */
float open_(vec3 p, vec3 s) {
  float k = 1.;
  for (int i = 0; i < 3; i++) {
    if (shade[i].w <= 0.) continue;
    vec3 c = shade[i].xyz - p;
    float t = dot(c, s), d = length(c - s * t);
    if (t > 0.) k *= smoothstep(shade[i].w * .72, shade[i].w * 1.25, d);
  }
  if (ring > 0. && abs(s.y) > .001) {
    float t = -p.y / s.y;
    if (t > 0.) k *= 1. - .75 * ring * ringDense(length((p + s * t).xz));
  }
  return k;
}`;

export const SKY = /* glsl */ `
uniform float cover, dust, drift;
uniform vec4 storm[3]; // where, and how strong
float skyAt(vec3 p) {
  float c = cos(drift), s = sin(drift);
  float whirl = 0., hush = 0., bank = 0.;
  for (int i = 0; i < 3; i++) {
    if (storm[i].w <= 0.) continue;
    float far = acos(clamp(dot(p, storm[i].xyz), -1., 1.)) / .24;
    if (far > 1.) continue;
    vec3 k = storm[i].xyz, e = normalize(cross(k, vec3(.03, 1., .02))), o = cross(k, e);
    float turn = atan(dot(p, o), dot(p, e)), arm = sin(turn * 2. * sign(k.y + .001) + log(far + .03) * 7. + time * 1.1) * .5 + .5;
    float body = smoothstep(1., .25, far + (1. - arm) * .42) * storm[i].w;
    whirl = max(whirl, body * (.55 + .45 * arm)); bank = max(bank, smoothstep(1., .5, far) * storm[i].w);
    hush = max(hush, smoothstep(.075, .045, far) * storm[i].w);
  }
  p = vec3(p.x * c - p.z * s, p.y, p.x * s + p.z * c);
  vec3 bend = vec3(cloud(p * 2.3 + 9.), cloud(p * 2.3 + 31.), cloud(p * 2.3 + 57.)) - .47;
  float k = cloud(p * vec3(2.6, 4.2, 2.6) + bend * 2.6) + (cloud(p * 17. + bend * 5.) - .47) * .2;
  float sky = smoothstep(.72 - cover * .34, 1.02 - cover * .34, k);
  return max(sky * (1. - bank * .8), whirl * (.72 + .5 * (k - .3))) * (1. - hush);
}`;

const VERTEX = /* glsl */ `
${LIFT}
uniform sampler2D mapA;
uniform float sea;
uniform vec3 eye;
uniform vec3 sun[2];
out vec3 vDir, vAt, vEye, vSun0, vSun1;
#ifdef CHUNKS
in float chunk;
in float deep;
uniform vec4 cPos[CHUNKS], cRot[CHUNKS];
vec3 turned(vec3 v, vec4 q) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
out float vDeep;
#endif
void main() {
  vDir = normalize(position);
  vec2 uv_ = vec2(atan(vDir.z, vDir.x) / 6.2831853 + .5, acos(clamp(vDir.y, -1., 1.)) / 3.14159265);
  vec4 a = textureLod(mapA, uv_, 0.);
  float h = max(a.r, mix(a.r, sea, step(-5., sea) * smoothstep(.55, .3, a.g)));
  vec3 p = vDir * (1. + lift(h));
  vEye = eye; vSun0 = sun[0]; vSun1 = sun[1];
#ifdef CHUNKS
  int i = int(chunk + .5);
  vDeep = deep;
  p = mix(p, vDir * .34, deep);
  vAt = p;
  vec4 back = vec4(-cRot[i].xyz, cRot[i].w);
  float s = max(.0001, cPos[i].w);
  vEye = turned(eye - cPos[i].xyz, back) / s; vSun0 = turned(sun[0], back); vSun1 = turned(sun[1], back);
  p = turned(p * s, cRot[i]) + cPos[i].xyz;
#else
  vAt = p;
#endif
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
}`;

const FRAGMENT = /* glsl */ `
in vec3 vDir, vAt, vEye, vSun0, vSun1;
out vec4 color;
uniform sampler2D mapA, mapB;
uniform float sea, texel, air, temp, hit;
uniform vec3 tint, airTint;
uniform int biome;
uniform sampler2D cap, photo, ids, facts; // facts: a value to colour each country by, and the share that died
uniform float real, wide, chosen, noon, tone;
uniform vec3 hue;
uniform vec4 dye, brine; // colours chosen by hand, and whether they are
uniform vec4 swell[3]; // tsunamis: where, and how far they have run
${NOISE}${LIGHT}${SKY}${LIFT}
float lod;
vec4 atA(vec3 p) { return textureLod(mapA, globe(p), lod); }
float detail(vec3 p, float fade) { return (cloud(p * 38.) - .47) * .05 * fade + (noise(p * 170.) - .5) * .006 * fade; }
#ifdef CHUNKS
in float vDeep;
/* What the inside of a world looks like where it broke. */
vec3 inside(vec3 p) {
  float r = length(p), n = cloud(p * 7.), m = ridges(p * 5. + n * 2.);
  float band = sin(r * 70. + n * 11.) * .5 + .5;
  vec3 rock = mix(vec3(.2, .13, .1), vec3(.38, .26, .18), band) * (.35 + n);
  float hot = smoothstep(.97, .4, r) * hit;
  return rock * .55 + glowing(hot * .95 + m * .5 * hot + (n - .47) * .8 * hot);
}
#endif
float mineAt(ivec2 i) { return step(abs(texelFetch(ids, ivec2((i.x + 2048) % 2048, clamp(i.y, 0, 1023)), 0).r * 255. - chosen), .5); }
void main() {
  vec3 n = normalize(vDir), look = normalize(vAt - vEye);
#ifdef CHUNKS
  if (vDeep > .004) {
    vec3 c = inside(vAt) + .0;
    vec3 f = normalize(cross(dFdx(vAt), dFdy(vAt))); if (dot(f, look) > 0.) f = -f;
    float l = max(0., dot(f, vSun0)) * dot(glow[0], vec3(.33));
    color = vec4(c * (.55 + l * 1.2), 1.);
    return;
  }
#endif
  float reach = length(vAt - vEye) * pixel, view = max(0., dot(n, -look));
  lod = clamp(log2(reach / max(.12, view) / texel), 0., 7.);
  vec4 a = atA(n), b = textureLod(mapB, globe(n), lod);
  float h = a.r, heat = a.g, burnt = a.b, wet = step(-5., sea);
  float fade = clamp(1.6 - reach * 260., .0, 1.), fine = detail(n, fade);
  float over = h - sea + fine * .4;
  float water = wet * smoothstep(.003, -.003, over) * smoothstep(.55, .3, heat);

  // The slope from three looks at the height.
  float e = max(texel, reach * 1.4);
  vec3 u = normalize(cross(n, abs(n.y) < .95 ? vec3(0., 1., 0.) : vec3(1., 0., 0.))), v = cross(n, u);
  vec3 pu = normalize(n + u * e), pv = normalize(n + v * e);
  float hu = atA(pu).r + detail(pu, fade), hv = atA(pv).r + detail(pv, fade), h0 = h + fine;
  // Real mountains are lifted far less than made-up ones when you look from close by.
  float steep = mix(1.7, 1., smoothstep(-.4, -.9, h)) * mix(1., mix(.42, .85, smoothstep(.0006, .003, reach)), real);
  vec3 up = normalize(n - (u * (lift(hu) - lift(h0)) + v * (lift(hv) - lift(h0))) / e * steep * (1. - water));
  float slope = 1. - max(0., dot(up, n));

  // Dry ground: soil, woods, rock, sand, snow.
  float wetness = cloud(n * 11. + 20.), speck = noise(n * 210.);
  vec3 soil = tint, rock = mix(vec3(.3, .26, .23), tint, .3);
  if (biome == 0) {
    float hotLand = smoothstep(16., 34., temp + 14. - 44. * n.y * n.y);
    soil = mix(mix(vec3(.3, .36, .14), vec3(.52, .45, .27), smoothstep(.42, .56, wetness)), vec3(.72, .52, .3), hotLand * .75);
  } else if (biome == 1) soil = mix(vec3(.62, .3, .14), vec3(.86, .58, .33), smoothstep(.36, .6, wetness + (noise(n * vec3(30., 90., 30.) + wetness * 12.) - .5) * .3));
  else if (biome == 2) soil = mix(vec3(.42, .46, .5), vec3(.7, .76, .8), wetness);
  else if (biome == 3) soil = mix(vec3(.05, .045, .045), vec3(.17, .12, .1), wetness);
  else soil = mix(vec3(.24, .225, .21), vec3(.55, .52, .48), smoothstep(.3, .62, wetness) * .7 + (speck - .5) * .2);
  vec4 was = vec4(0.);
  if (real > .5) {
    // The photograph shows the woods and the ice too, so where those are gone something else has to show.
    was = textureLod(cap, globe(n), lod);
    vec3 pic = textureLod(photo, globe(n), clamp(log2(reach / max(.12, view) * wide / 6.2832), 0., 8.)).rgb;
    vec3 bare = biome == 0 ? soil : rock;
    float lost = max(clamp((was.g - b.r) / max(.08, was.g), 0., 1.) * step(.05, was.g) * .75, smoothstep(.1, .7, was.a - b.b) * step(.05, was.a));
    soil = mix(pic, bare, lost);
  }
  if (dye.a > 0.) soil = dye.rgb * clamp(dot(soil, vec3(.33)) / (real > .5 ? .22 : .42), .25, 2.2);
  vec3 ground = soil * mix(.8 + .4 * speck, .92 + .16 * speck, real);
  float wood = max(0., b.r - was.g) * (.75 + .5 * noise(n * 130.));
  ground = mix(ground, mix(vec3(.035, .11, .035), vec3(.1, .2, .05), wetness) * (.7 + .6 * noise(n * 320.)), clamp(wood * 1.25, 0., 1.));
  if (wet > 0.) ground = mix(ground, vec3(.78, .68, .46), smoothstep(.022, .003, over) * .75 * (1. - b.b) * (1. - real * .85));
  ground = mix(ground, rock * (.7 + .5 * speck), smoothstep(.03, .16, slope) * .85 * (1. - real * .75 * smoothstep(-.4, -.2, h)));
  ground = mix(ground, rock * 1.05, smoothstep(.24, .36, over) * .7 * float(biome == 0) * (1. - real));
  float streets = max(smoothstep(.1, .03, abs(noise(n * 95.) - .5)), smoothstep(.1, .03, abs(noise(n * 95. + 40.) - .5)));
  ground = mix(ground, mix(vec3(.36, .35, .34), vec3(.6, .58, .55), speck) * (1. - streets * .4), smoothstep(.06, .5, b.g) * .8 * (1. - real * .72));
  vec3 snow = vec3(.86, .92, 1.) * (.9 + .15 * speck);
  if (dye.a > 0.) snow = mix(snow, dye.rgb * 1.1, .65);
  float white = smoothstep(.25, .7, b.b + (wetness - .47) * .5 + max(0., over - .3) * 2.4 * wet * (1. - real));
  // The sea, from the deep to the beach.
  float deep = smoothstep(-.42, 0., over);
  vec3 blue = mix(vec3(.004, .026, .09), vec3(.012, .12, .28), deep);
  blue = mix(blue, vec3(.05, .42, .46), pow(deep, real > .5 ? 34. : 9.) * (1. - real * .45)) + vec3(.02, .05, .08) * (wetness - .47);
  if (brine.a > 0.) blue = brine.rgb * (.1 + .55 * deep * deep + .5 * pow(deep, 16.));
  ground = mix(ground, blue, water);
  for (int i = 0; i < 3; i++) if (swell[i].w > 0.) {
    float off = acos(clamp(dot(n, swell[i].xyz), -1., 1.)) - swell[i].w, weak = smoothstep(1.5, .2, swell[i].w);
    float crest = exp(-off * off * 2600.) + .35 * exp(-pow(off + .05, 2.) * 1800.);
    ground = mix(ground, vec3(.75, .85, .88), crest * weak * (.55 + .5 * noise(n * 90.)) * max(water, smoothstep(.05, .02, over) * wet));
  }
  up = normalize(mix(up, n, water));
  float floe = white * smoothstep(.05, .12, abs(noise(n * 24. + wetness * 3.) - .5) + .06);
  ground = mix(ground, snow, mix(white, floe, water));
  water *= 1. - floe;
  ground = mix(ground, vec3(.045, .038, .034) * (.6 + .9 * speck), burnt * .9 * (1. - water));
  // Sick land.
  ground = mix(ground, mix(vec3(.3, .34, .04), vec3(.18, .06, .2), wetness * 1.2 - .1), smoothstep(.02, .5, b.a) * .85);
  // Under the crust: layers of rock, then the mantle.
  float depth = smoothstep(-.42, -.62, h);
  vec3 layer = mix(vec3(.17, .1, .075), vec3(.42, .27, .17), sin(h * 46. + wetness * 9.) * .5 + .5) * (.5 + .8 * speck);
  ground = mix(ground, layer, depth * (1. - water));

  float mine = 0.;
  if (chosen > 0.) {
    vec2 at_ = globe(n) * vec2(2048., 1024.) - .5, f = fract(at_); ivec2 i = ivec2(floor(at_));
    mine = smoothstep(.3, .7, mix(mix(mineAt(i + ivec2(0, 0)), mineAt(i + ivec2(1, 0)), f.x), mix(mineAt(i + ivec2(0, 1)), mineAt(i + ivec2(1, 1)), f.x), f.y)) * smoothstep(-.003, .003, over);
    ground = mix(ground, ground * 1.25 + vec3(.2, .07, .015), mine * .55);
  }
  vec4 fact = vec4(0.);
  if (tone > 0.) {
    ivec2 at_ = ivec2(globe(n) * vec2(2048., 1024.)); fact = texelFetch(facts, ivec2(int(texelFetch(ids, ivec2(at_.x % 2048, min(at_.y, 1023)), 0).r * 255. + .5), 0), 0) * smoothstep(-.003, .003, over);
    if (tone > 1.5) ground = mix(ground, hue * (.25 + 1.6 * dot(ground, vec3(.33))), fact.r * .62);
  }
  vec3 lit = vec3(0.), haze = vec3(0.);
  float day = 0., cloudShade = 0., thick = min(1., air * 1.4);
  vec3 suns[2] = vec3[2](vSun0, vSun1);
  for (int i = 0; i < 2; i++) {
    if (dot(glow[i], glow[i]) < 1e-5) continue;
    vec3 s = suns[i];
    float d = dot(n, s), free_ = open_(vAt * 1.003, s), soft = smoothstep(-.12 * thick - .02, .16, d) * free_;
    float lamp = max(0., dot(up, s)) * smoothstep(-.03, .05, d) * free_;
    // The walls of a deep hole hide its floor from a low sun.
    lamp *= mix(1., smoothstep(.1, .75, d), smoothstep(-.6, -2., h));
    vec3 through = mix(vec3(1.), mix(vec3(1., .42, .18), vec3(1.), smoothstep(-.02, .34, d)), thick);
    if (cover > .02 && i == 0) { cloudShade = skyAt(normalize(n + s * .03)); lamp *= 1. - .62 * cloudShade; }
    vec3 sheen = vec3(0.);
    if (water > .01) {
      vec3 wave = normalize(n + (vec3(noise(n * 150. + time * .5), noise(n * 150. + 40. - time * .4), noise(n * 150. + 80.)) - .5) * .05 * clamp(1.7 - reach * 420., .12, 1.)), half_ = normalize(s - look);
      sheen = vec3(1., .9, .74) * (pow(max(0., dot(wave, half_)), 170.) * (1.5 - real) + pow(max(0., dot(n, half_)), 16.) * .1) * soft * water * (1. - cloudShade * .8);
      sheen += airTint * pow(1. - view, 4.) * soft * .7 * thick * water;
    }
    lit += (ground * (lamp * 1.2 * through + airTint * soft * .07 * thick + .0) + sheen * through) * glow[i];
    day += soft * dot(glow[i], vec3(.33));
    vec3 a_ = mix(vec3(1., .38, .13), airTint, smoothstep(-.1, .28, d));
    haze += a_ * smoothstep(-.28, .14, d) * free_ * glow[i];
  }
  lit += ground * noon * 1.1 * max(.35, dot(up, -look)) * (1. - min(1., day * 1.2));
  vec3 c = lit + ground * vec3(.006, .008, .013) + vec3(.05, .016, .004) * mine + hue * fact.r * .07 * step(1.5, tone);
  // Lights of the towns.
  float night = 1. - smoothstep(.02, .3, day + max(0., noon - .4)), lights = smoothstep(.04, .5, b.g) * (.03 + pow(noise(n * 260.), 6.) * 9. + streets * (.12 + pow(noise(n * 120.), 3.)) * 1.1);
  lights *= 1. - fact.g;
  c += mix(vec3(1., .62, .26), vec3(1., .86, .62), speck) * lights * night * (1. - water) * (1. - b.a) * .5;
  c += vec3(.35, .5, .05) * smoothstep(.05, .6, b.a) * (.05 + .2 * noise(n * 50. + time * .3)) * night;
  // Heat: a dark crust with bright seams first, then all of it.
  vec3 flowing = n + (vec3(noise(n * 9. + time * .02), noise(n * 9. + 30.), noise(n * 9. + 60. - time * .02)) - .5) * .12;
  float seams = ridges(flowing * 13. + vec3(time * .008)), blot = cloud(n * 16. - time * .012);
  float crust = smoothstep(.3, .75, seams * .75 + (blot - .47) * .9 + .12);
  float hot = min(heat, 1.5) * mix(.18 + .85 * crust, .55 + .5 * crust, smoothstep(.9, 2.1, heat)) * .92;
  hot = max(hot, a.a * (.75 + .3 * seams) * step(.03, a.a) * 1.25);
  float ember = smoothstep(.06, .3, max(heat, a.a));
  c = mix(c, c * .4 + ground * .02, ember * .8) + glowing(hot) * ember * (.72 + .28 * max(0., dot(up, -look)));
  // Air between you and the ground.
  float veil = pow(1. - view, 3.);
  c = mix(c, haze * .55, clamp(veil * .7 * thick, 0., 1.) * smoothstep(0., .05, dot(haze, vec3(1.))));
  c += haze * .022 * thick;
  c = mix(c, vec3(.32, .22, .14) * (day * .8 + .01), dust * .6 * (1. - ember));
  color = vec4(c, 1.);
}`;

const CLOUDS = /* glsl */ `
in vec3 vDir; out vec4 color;
uniform vec3 eye, airTint, fleece;
uniform float air, temp, noon;
uniform sampler2D mapA;
${NOISE}${LIGHT}${SKY}
void main() {
  vec3 n = normalize(vDir), look = normalize(n * 1.028 - eye);
  float sky = skyAt(n);
  // Heat from below tears the clouds open.
  float heat = textureLod(mapA, globe(n), 3.).g;
  sky *= smoothstep(.55, .1, heat);
  if (sky < .004) discard;
  vec3 c = vec3(0.);
  for (int i = 0; i < 2; i++) {
    if (dot(glow[i], glow[i]) < 1e-5) continue;
    vec3 s = sun[i];
    float d = dot(n, s), free_ = open_(n * 1.03, s), under = i == 0 ? skyAt(normalize(n + s * .022)) : sky;
    float fluff = clamp(.78 + (sky - under) * 1.25, .32, 1.25);
    c += mix(vec3(1., .5, .28), vec3(1.), smoothstep(-.02, .32, d)) * fluff * (max(0., d) * 1.25 + .1 * smoothstep(-.12, .1, d)) * free_ * glow[i];
  }
  vec3 patch_ = n * 5., middle = fract(patch_) - .5;
  float cell = grain(floor(patch_) + floor(time * 1.3)), bolt = step(.985, cell) * smoothstep(.45, .0, length(middle)) * 2. * pow(fract(time * 1.3), .3) * step(.6, noise(vec3(time * 21., 0., 0.)));
  c += vec3(.6, .7, 1.) * bolt * sky * 1.2 * (1. - smoothstep(0., .3, max(c.r, c.b)));
  c = c * fleece + fleece * noon * .5 * (1. - min(1., c.r * 2.));
  c = mix(c, c * vec3(.55, .4, .28), dust);
  c += vec3(.008, .01, .014);
  float edge = max(0., dot(n, -look));
  color = vec4(c, sky * .95 * smoothstep(.0, .22, edge) * min(1., air * 3.));
}`;

const AIR = /* glsl */ `
in vec3 vDir; out vec4 color;
uniform vec3 eye, airTint;
uniform float air, dust;
${NOISE}${LIGHT}
void main() {
  vec3 d = normalize(vDir * 1.35 - eye), m = eye + d * max(0., -dot(eye, d));
  float up = max(0., length(m) - 1.);
  vec3 n = normalize(m), c = vec3(0.);
  float lit_ = 0.;
  for (int i = 0; i < 2; i++) {
    float s = dot(n, sun[i]), lit = smoothstep(-.42, .5, s) * mix(1., open_(n * 1.02, sun[i]), .8);
    c += mix(vec3(1., .4, .15), airTint, smoothstep(-.2, .32, s)) * lit * glow[i];
    lit_ += lit * dot(glow[i], vec3(.33));
  }
  c *= exp(-up * 62.) * .95 + exp(-up * 15.) * .28;
  c = mix(c, c * vec3(1., .6, .35), dust);
  float curtain = smoothstep(.78, .9, abs(n.y)) * exp(-up * 26.) * smoothstep(0., .02, up);
  c += mix(vec3(.15, 1., .55), vec3(.7, .25, .8), smoothstep(.0, .07, up)) * curtain * pow(noise(n * 24. + vec3(time * .25, 0., 0.)), 2.) * max(0., 1. - lit_) * smoothstep(0., .25, airTint.b - airTint.r);
  color = vec4(c * min(1., air * 1.6) * smoothstep(.34, .2, up), 1.);
}`;

const SHELL = /* glsl */ `out vec3 vDir; uniform float at; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(vDir * at, 1.); }`;

export interface PlanetLook { ground: THREE.ShaderMaterial; clouds: THREE.ShaderMaterial; air: THREE.ShaderMaterial }

export function planetLook(): PlanetLook {
  const u = {
    ...uniforms(), ...lightUniforms(), mapA: { value: null }, mapB: { value: null }, sea: { value: 0 }, texel: { value: 0.003 }, air: { value: 0 }, temp: { value: 0 }, hit: { value: 1 },
    tint: { value: new THREE.Vector3() }, airTint: { value: new THREE.Vector3(0.24, 0.54, 1) }, biome: { value: 0 }, cover: { value: 0 }, dust: { value: 0 }, drift: { value: 0 },
    cap: { value: null }, photo: { value: null }, ids: { value: null }, facts: { value: null }, tone: { value: 0 }, hue: { value: new THREE.Vector3() }, real: { value: 0 }, wide: { value: 2048 }, chosen: { value: 0 }, noon: { value: 0 }, dye: { value: new THREE.Vector4() }, brine: { value: new THREE.Vector4() }, fleece: { value: new THREE.Vector3(1, 1, 1) },
    storm: { value: [0, 1, 2].map(() => new THREE.Vector4()) }, swell: { value: [0, 1, 2].map(() => new THREE.Vector4()) },
  };
  const base = { glslVersion: THREE.GLSL3, defines: defines() };
  return {
    ground: new THREE.ShaderMaterial({ ...base, vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: u }),
    clouds: new THREE.ShaderMaterial({ ...base, vertexShader: SHELL, fragmentShader: CLOUDS, uniforms: { ...u, at: { value: 1.028 } }, transparent: true, depthWrite: false }),
    air: new THREE.ShaderMaterial({ ...base, vertexShader: SHELL, fragmentShader: AIR, uniforms: { ...u, at: { value: 1.35 } }, transparent: true, depthWrite: false, side: THREE.BackSide, blending: THREE.AdditiveBlending }),
  };
}

/** A copy with its own numbers. Pictures are shared, not copied. */
const own = (u: Record<string, THREE.IUniform>) => Object.fromEntries(Object.entries(u).map(([k, { value: v }]) => [k, { value: v?.isTexture ? v : Array.isArray(v) ? v.map((x) => x.clone()) : v?.clone ? v.clone() : v }]));

export function chunkLook(from: THREE.ShaderMaterial): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide, defines: { ...defines(), CHUNKS },
    uniforms: { ...own(from.uniforms), ...uniforms(), cPos: { value: Array.from({ length: CHUNKS }, () => new THREE.Vector4()) }, cRot: { value: Array.from({ length: CHUNKS }, () => new THREE.Vector4(0, 0, 0, 1)) } },
  });
  return m;
}
