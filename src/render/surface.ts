import * as THREE from 'three';
import type { Biome, Body } from '../sim/body';
import type { Cover } from '../sim/society';
import type { V3 } from '../sim/vec';
import { atlas } from './atlas';
import { GRID, RURAL } from '../sim/nations';
import { defines, NOISE, quality, uniforms } from './glsl';

/** The height of the sea for an amount of water. */
export const seaLevel = (water: number) => (water < 0.02 ? -9 : -0.5 + water * 0.85);

export interface Brush {
  at: V3;
  /** Radius on the globe in radians. */
  size: number;
  shape: 'soft' | 'crater' | 'cone' | 'cracks' | 'wave';
  dig?: number; raise?: number; heat?: number; scorch?: number; crack?: number;
  forest?: number; city?: number; ice?: number; plague?: number;
  /** Brings the ground back to what it was at the beginning, 0 to 1. */
  mend?: number;
}

const HEAD = /* glsl */ `
layout(location = 0) out vec4 outA; // height, heat, scorch, cracks
layout(location = 1) out vec4 outB; // forest, city, ice, plague
in vec2 vUv;
uniform sampler2D mapA, mapB, cap; // cap: a measured world, untouched
uniform float seed, sea, temp, air, real;
uniform int biome;
${NOISE}
// A place's own values are read by pixel. Through the globe and back they would blur a little every pass.
#define OWN(map) texelFetch(map, ivec2(gl_FragCoord.xy), 0)
vec4 atA(vec3 p) { return textureLod(mapA, globe(p), 0.); }
vec4 atB(vec3 p) { return textureLod(mapB, globe(p), 0.); }`;

const GROUND = /* glsl */ `
/* Old craters of every size, for worlds without weather. */
float pits(vec3 p) {
  vec3 i = floor(p), f = p - i;
  float s = 0.;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
    vec3 c = vec3(x, y, z), at = c + vec3(grain(i + c), grain(i + c + 7.7), grain(i + c + 13.1)) * .8 + .1;
    float r = .12 + .4 * pow(grain(i + c + 3.3), 3.), d = length(f - at) / r;
    s += (d < 1. ? -(1. - d * d) * .8 : 0.) * r + exp(-pow((d - 1.05) / .16, 2.)) * r * .34;
  }
  return s;
}
vec4 ground(vec3 n) {
  if (real > .5) return vec4(textureLod(cap, vUv, 0.).r, 0., 0., 0.);
  vec3 p = n + seed * 3.17, bend = vec3(cloud(p * 1.9), cloud(p * 1.9 + 11.), cloud(p * 1.9 + 23.)) - .47;
  float land = cloud(p * 1.45 + bend * 1.5) - .47, rough = cloud(p * 9. + bend * 2.) - .47;
  float range = smoothstep(.44, .66, noise(p * 2.7 + 17.) * .6 + cloud(p * 5.) * .5) * ridges(p * 5.6 + bend * 2.);
  float h = land * 1.75 + rough * .16;
  if (biome == 0) h = land * 1.9 + rough * .14 + range * .42 * smoothstep(-.02, .16, land);
  if (biome == 1) h = land * 1. + rough * .1 + range * .34 + (abs(noise(p * vec3(16., 40., 16.) + bend * 14.) - .5)) * .05 - smoothstep(.05, .0, abs(noise(p * 2.4 + 5.) - .5)) * .3;
  if (biome == 2) h = land * 1.3 + ridges(p * 3.5) * .2 + rough * .1;
  if (biome == 3) h = land * 1.2 + ridges(p * 7. + bend * 3.) * .34 - .12;
  if (biome == 4) h = land * .5 + rough * .12 + pits(p * 2.6) * .55 + pits(p * 6.5 + 9.) * .22 + pits(p * 15. + 4.) * .09;
  return vec4(clamp(h, -.8, .85), 0., 0., 0.);
}`;

const START = /* glsl */ `${HEAD}${GROUND}
void main() {
  vec3 n = unglobe(vUv);
  vec4 g = ground(n);
  float over = g.r - sea, wood = 0., town = 0., ice = 0.;
  if (biome == 0) {
    wood = smoothstep(.0, .03, over) * smoothstep(.34, .2, over) * smoothstep(.4, .52, cloud(n * 5. + seed)) * smoothstep(.86, .7, abs(n.y));
    town = smoothstep(.55, .74, noise(n * 6. + seed * 2.) * .6 + noise(n * 14. + seed) * .4) * smoothstep(.004, .02, over) * smoothstep(.2, .1, over) * smoothstep(.75, .6, abs(n.y));
    ice = smoothstep(.84, .93, abs(n.y) + (cloud(n * 9.) - .47) * .2);
  }
  if (biome == 2) ice = .9;
  if (real > .5) { vec4 c = textureLod(cap, vUv, 0.); wood = c.g; town = c.b; ice = c.a; }
  outA = g; outB = vec4(wood, town, ice, 0.);
}`;

const STROKE = /* glsl */ `${HEAD}${GROUND}
/* How close a place is to the edge between two plates. */
float plates(vec3 p) {
  vec3 i = floor(p), f = p - i;
  float one = 9., two = 9.;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
    vec3 c = vec3(x, y, z), at_ = c + vec3(grain(i + c), grain(i + c + 7.7), grain(i + c + 13.1));
    float d = length(f - at_);
    if (d < one) { two = one; one = d; } else two = min(two, d);
  }
  return two - one;
}
uniform vec3 at;
uniform float size, dig, raise_, heat, scorch, crack, forest, city, ice, plague, mend;
uniform int shape;
void main() {
  vec3 n = unglobe(vUv);
  vec4 a = OWN(mapA), b = OWN(mapB);
  float away = acos(clamp(dot(n, at), -1., 1.)) / size;
  if (away > 4.) { outA = a; outB = b; return; }
  // Nothing in nature has a clean round edge.
  vec3 side = (n - at * dot(n, at)) / max(1e-4, size);
  float edge = (noise(at * 31. + side * 2.4) - .5) * .3 + (noise(at * 17. + side * 7.) - .5) * .13, d = max(0., away * (1. + edge * smoothstep(0., .5, away)));
  float soft = smoothstep(1., 0., d), full = smoothstep(1.05, .8, d);
  if (shape == 1) {
    float bowl = d < 1. ? 1. - d * d : 0.;
    bowl = mix(bowl, min(1., bowl * 1.7), .6);
    float rim = exp(-pow((d - 1.06) / .17, 2.)), rays = pow(noise(at * 9. + normalize(side + 1e-5) * 6.5), 3.) * smoothstep(3.4, 1., d) * step(.9, d);
    a.r += -bowl * dig + rim * min(.16, dig * .24) * (1. - smoothstep(-.6, -1.4, a.r));
    a.g += heat * (full + .7 * rim + rays * .8);
    a.b += scorch * (smoothstep(2.1, .8, d) + rays * 1.8);
    float gone = smoothstep(1.7, 1., d);
    b *= 1. - gone;
  } else if (shape == 2) {
    float cone = pow(max(0., 1. - d), 1.5), mouth = smoothstep(.13, .07, d);
    a.r += raise_ * (cone - mouth * .2);
    float run = smoothstep(.52, .7, noise(at * 5. + normalize(side + 1e-5) * 4.6)) * smoothstep(1.5, .1, d);
    a.g += heat * (mouth * 1.6 + run);
    a.b += scorch * full; b *= 1. - max(full * .7, run);
  } else if (shape == 3) {
    vec3 w = n + (vec3(noise(n * 14.), noise(n * 14. + 9.), noise(n * 14. + 19.)) - .5) * .07 + (vec3(noise(n * 50.), noise(n * 50. + 9.), noise(n * 50. + 19.)) - .5) * .016;
    float line = smoothstep(.05, .012, plates(w * 5.)) + .6 * smoothstep(.06, .015, plates(w * 12. + 4.));
    line *= smoothstep(1., .55, d);
    a.a += crack * line; a.g += heat * line; a.r += (noise(n * 22.) - .5) * raise_ * soft - line * dig;
    b.g *= 1. - soft * .75;
  } else if (shape == 4) {
    // Water that runs up the coast and takes what stands there.
    float front = smoothstep(.16, .05, abs(away - 1.) * size), over = a.r - sea, low = step(0., over) * smoothstep(.03, .013, over);
    float gone = front * low * dig;
    b.rg *= 1. - gone; b.b *= 1. - gone * .5; a.g *= 1. - front * step(over, .02) * .5;
  } else {
    float grainy = .6 + .8 * noise(n * 60.);
    a.r += (raise_ * (.85 + .3 * noise(n * 26.)) - dig) * soft;
    a.g += heat * soft; a.b += scorch * soft * grainy;
    b.r += forest * soft * grainy; b.g += city * soft * smoothstep(.3, .62, noise(n * 34.) * .6 + noise(n * 80.) * .5);
    b.b += ice * soft * (.8 + .4 * grainy); b.a += plague * soft * step(.02, b.g);
    if (heat < 0.) { a.a *= 1. - soft; }
  }
  if (mend > 0.) { float m = min(1., mend * full); vec4 g = ground(n); a = mix(a, g, m); b.a *= 1. - m; }
  outA = vec4(clamp(a.r, -4.3, 1.1), clamp(a.g, 0., 2.2), clamp(a.ba, 0., 1.));
  outB = clamp(b, 0., 1.);
}`;

const LIVE = /* glsl */ `${HEAD}
uniform float dt, texel;
void main() {
  vec3 n = unglobe(vUv);
  vec4 a = OWN(mapA), b = OWN(mapB);
  vec3 u = normalize(cross(n, abs(n.y) < .95 ? vec3(0., 1., 0.) : vec3(1., 0., 0.))), v = cross(n, u);
  vec4 a1 = atA(normalize(n + u * texel)), a2 = atA(normalize(n - u * texel)), a3 = atA(normalize(n + v * texel)), a4 = atA(normalize(n - v * texel));
  vec4 b1 = atB(normalize(n + u * texel)), b2 = atB(normalize(n - u * texel)), b3 = atB(normalize(n + v * texel)), b4 = atB(normalize(n - v * texel));
  vec4 near = (b1 + b2 + b3 + b4) * .25;
  float h = a.r, over = h - sea, dry = smoothstep(-.004, .006, over), wet = step(-5., sea);
  float warm = temp + 14. - 44. * n.y * n.y * (.4 + .6 * min(1., air * 1.7)) - max(0., over) * 46. * step(-5., sea) + (noise(n * 6. + seed) - .5) * 7.;
  vec4 now = real > .5 ? textureLod(cap, vUv, 0.) : vec4(0.);
  // Molten rock runs downhill, and cools at the top before it does deep down.
  // It never gets hotter than the place it came from, or it would feed itself.
  float above = max(max(a1.g * step(h + .004, a1.r), a2.g * step(h + .004, a2.r)), max(a3.g * step(h + .004, a3.r), a4.g * step(h + .004, a4.r)));
  float heat = a.g + ((a1.g + a2.g + a3.g + a4.g) * .25 - a.g) * min(.5, dt * .25);
  heat += max(0., above * .97 - heat) * smoothstep(.35, .6, above) * min(.3, dt * .3);
  float ember = smoothstep(-.9, -2.6, h) * .95 + smoothstep(-2.8, -4.1, h) * .7;
  ember = max(ember, smoothstep(420., 760., temp) * smoothstep(.06, -.12, h + (noise(n * 9. + seed) - .5) * .2) * 1.15 + smoothstep(900., 1700., temp) * .8);
  heat = mix(heat, ember, 1. - exp(-dt * (heat > ember ? (over < 0. ? .1 : .045) : .3)));
  float burnt = max(a.b * exp(-dt * .011), smoothstep(.3, .8, heat) * .95), crack = a.a * exp(-dt * .012);
  // Woods: they need water, mild weather and time.
  float damp_ = smoothstep(.36, .5, cloud(n * 5. + seed)), mild = smoothstep(-6., 5., warm) * smoothstep(46., 34., warm);
  if (real > .5 && biome == 0) damp_ = max(now.g, b.r * .95);
  float room = dry * damp_ * mild * wet * smoothstep(.4, .28, over) * smoothstep(.55, .2, burnt) * smoothstep(.05, .25, air);
  float wood = b.r;
  wood += dt * (.05 * wood * (room - wood) + .12 * max(0., near.r - wood) * room) - dt * (.5 * wood * (1. - mild) + 3. * wood * smoothstep(.12, .3, heat));
  // Towns grow from towns.
  float site = smoothstep(.34, .62, noise(n * 9. + seed) * .5 + noise(n * 27. + seed) * .35 + noise(n * 70.) * .2) * smoothstep(.36, .16, over);
  // On a real world towns belong where they are, and where someone painted them.
  if (real > .5 && biome == 0) site = max(now.b, b.g * smoothstep(.05, .12, b.g)) * 1.01;
  float fine = dry * smoothstep(-22., -4., warm + real * 12.) * smoothstep(58., 44., warm) * smoothstep(.04, .2, air) * smoothstep(.5, .15, burnt);
  float town = b.g;
  town += dt * (.05 * town * (site * fine - town) + .1 * max(0., near.g - town) * site * fine);
  town -= dt * town * ((1. - fine) * .35 + 4. * smoothstep(.1, .3, heat) + .5 * smoothstep(.75, 1., b.b) + .32 * b.a);
  // The Earth is as full as it was counted. What was lost comes back, but no more than that.
  if (real > .5 && biome == 0) town = min(town, max(b.g, now.b));
  // The sickness follows the towns and dies out with them.
  float ill = b.a + dt * (.9 * max(0., near.a - b.a) * step(.015, b.g) + .1 * b.a * step(.05, b.g) - .35 * b.a * step(b.g, .03) - .05 * b.a);
  float cold = smoothstep(-3., -15., warm + real * (13. - now.a * 26.)) * max(wet, real * now.a), white = mix(b.b, cold, 1. - exp(-dt * (b.b > cold ? .1 : .16)));
  white *= 1. - min(1., smoothstep(.1, .4, heat) * dt * 4.);
  outA = vec4(h, clamp(heat, 0., 2.2), clamp(burnt, 0., 1.), clamp(crack, 0., 1.));
  outB = clamp(vec4(wood, town, white, ill), 0., 1.);
}`;

/** A measured world is kept as what changed on it, so a small copy does not cost it its coastlines. */
const COPY = /* glsl */ `${HEAD}
uniform float add_;
void main() {
  outA = textureLod(mapA, vUv, 0.); outB = textureLod(mapB, vUv, 0.);
  if (add_ == 0.) return;
  vec4 c = textureLod(cap, vUv, 0.);
  outA.r += c.r * add_; outB.rgb += c.gba * add_;
  if (add_ > 0.) { outA = vec4(clamp(outA.r, -4.3, 1.1), max(outA.gba, 0.)); outB = clamp(outB, 0., 1.); }
}`;

/** Shares of the globe, in a picture small enough to read back. */
const COUNT = /* glsl */ `
out vec4 color; in vec2 vUv;
uniform sampler2D mapA, mapB;
void main() {
  vec4 a = vec4(0.), b = vec4(0.);
  for (int y = 0; y < 8; y++) for (int x = 0; x < 8; x++) {
    vec2 at = (floor(vec2(vUv.x * 32., fract(vUv.y * 2.) * 16.)) + (vec2(x, y) + .5) / 8.) / vec2(32., 16.);
    a += textureLod(mapA, at, 0.); b += textureLod(mapB, at, 0.);
  }
  color = vUv.y < .5 ? b / 64. : vec4(smoothstep(.2, .6, a.g / 64.), a.b / 64., 0., 1.);
}`;

/** How much of the people and their towns is left, for a world that is counted by country. */
const LEFT = /* glsl */ `
out vec4 color; in vec2 vUv;
uniform sampler2D mapA, mapB, cap; uniform float sea;
void main() {
  float now = 0., was = 0., fine = 0.;
  for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) {
    vec2 at = vUv + (vec2(x, y) - 1.5) / 4. / vec2(${GRID}., ${GRID / 2}.);
    vec4 a = textureLod(mapA, at, 0.), b = textureLod(mapB, at, 0.), c = textureLod(cap, at, 0.);
    float dry = max(step(c.r, ${(-0.5 + 0.55 * 0.85).toFixed(4)}), smoothstep(-.004, .003, a.r - sea));
    now += b.g; was += c.b; fine += dry * smoothstep(.6, .15, a.g) * smoothstep(.75, .3, a.b) * smoothstep(1., .6, b.b - c.a) * (1. - b.a);
  }
  float r = (now + fine * ${RURAL}) / (was + 16. * ${RURAL});
  color = vec4(min(r, 1.99) / 1.9921875, 0., 0., 1.);
}`;

const VERTEX = /* glsl */ `out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;
const BIOMES: Biome[] = ['earth', 'desert', 'ice', 'lava', 'bare'];
const SHAPES = ['soft', 'crater', 'cone', 'cracks', 'wave'] as const;

const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
quad.frustumCulled = false;

function pass(fragmentShader: string, extra: Record<string, { value: unknown }> = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, vertexShader: VERTEX, fragmentShader, depthTest: false, depthWrite: false, defines: defines(),
    uniforms: { ...uniforms(), mapA: { value: null }, mapB: { value: null }, seed: { value: 0 }, sea: { value: 0 }, temp: { value: 0 }, air: { value: 0 }, biome: { value: 0 }, cap: { value: null }, real: { value: 0 }, ...extra },
  });
}

export const targetFor = (width: number, mips = true) => {
  const t = new THREE.WebGLRenderTarget(width, width / 2, {
    count: 2, type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: mips,
    minFilter: mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping,
  });
  t.texture.colorSpace = THREE.NoColorSpace;
  return t;
};

/** The passes that draw into the maps, and the spare maps they need. */
export class Painter {
  private start = pass(START);
  private live = pass(LIVE, { dt: { value: 0 }, texel: { value: 0 } });
  private copy = pass(COPY, { add_: { value: 0 } });
  private stroke = pass(STROKE, { at: { value: new THREE.Vector3() }, ...Object.fromEntries(['size', 'dig', 'raise_', 'heat', 'scorch', 'crack', 'forest', 'city', 'ice', 'plague', 'mend', 'shape'].map((k) => [k, { value: 0 as unknown }])) });
  private count = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERTEX, fragmentShader: COUNT, depthTest: false, depthWrite: false, uniforms: { mapA: { value: null }, mapB: { value: null } } });
  private counted = new THREE.WebGLRenderTarget(32, 32, { depthBuffer: false });
  private left = pass(LEFT);
  private lefts = new THREE.WebGLRenderTarget(GRID, GRID / 2, { depthBuffer: false });
  private spare = new Map<number, THREE.WebGLRenderTarget>();

  constructor(readonly gl: THREE.WebGLRenderer) {}

  draw(material: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget, from?: THREE.WebGLRenderTarget): void {
    if (from) { material.uniforms.mapA.value = from.textures[0]; material.uniforms.mapB.value = from.textures[1]; }
    quad.material = material;
    const was = this.gl.getRenderTarget(), auto = this.gl.autoClear;
    this.gl.autoClear = false;
    this.gl.setRenderTarget(to); this.gl.render(quad, camera); this.gl.setRenderTarget(was);
    this.gl.autoClear = auto;
  }

  private about(m: THREE.ShaderMaterial, b: Body): void {
    const u = m.uniforms;
    u.seed.value = (b.seed % 997) * 0.37; u.sea.value = seaLevel(b.water); u.temp.value = b.temp; u.air.value = b.air; u.biome.value = BIOMES.indexOf(b.biome);
    const cap = atlas.get(b.real)?.cap;
    u.cap.value = cap ?? null; u.real.value = cap ? 1 : 0;
  }

  private swap(s: Surface, m: THREE.ShaderMaterial): void {
    const to = this.spare.get(s.width) ?? targetFor(s.width);
    this.draw(m, to, s.maps);
    this.spare.set(s.width, s.maps);
    s.maps = to;
  }

  begin(s: Surface, b: Body): void { this.about(this.start, b); this.draw(this.start, s.maps); }

  paint(s: Surface, b: Body, brush: Brush): void {
    this.about(this.stroke, b);
    const u = this.stroke.uniforms;
    (u.at.value as THREE.Vector3).set(...brush.at).normalize();
    u.shape.value = SHAPES.indexOf(brush.shape); u.size.value = brush.size; u.raise_.value = brush.raise ?? 0;
    for (const k of ['dig', 'heat', 'scorch', 'crack', 'forest', 'city', 'ice', 'plague', 'mend'] as const) u[k].value = brush[k] ?? 0;
    this.swap(s, this.stroke);
    s.changed = true;
  }

  age(s: Surface, b: Body, dt: number): void {
    this.about(this.live, b);
    this.live.uniforms.dt.value = Math.min(4, dt); this.live.uniforms.texel.value = Math.max((2 * Math.PI) / s.width, 0.006) * 1.2;
    this.swap(s, this.live);
  }

  duplicate(from: THREE.WebGLRenderTarget, width: number, mips = false, add = 0, real?: string): THREE.WebGLRenderTarget {
    const t = targetFor(width, mips);
    this.compare(add, real); this.draw(this.copy, t, from);
    return t;
  }
  private compare(add: number, real?: string): void { const cap = atlas.get(real)?.cap; this.copy.uniforms.cap.value = cap ?? null; this.copy.uniforms.add_.value = cap ? add : 0; }

  /** A small copy to come back to, and the way back. */
  keep(s: Surface, width: number): THREE.WebGLRenderTarget { return this.duplicate(s.maps, Math.min(s.width, width), false, -1, s.real); }
  put(from: THREE.WebGLRenderTarget, s: Surface): void { this.compare(1, s.real); this.draw(this.copy, s.maps, from); }

  resize(s: Surface, width: number): void {
    if (s.width === width || s.real) return;
    const old = s.maps;
    s.maps = this.duplicate(old, width, true);
    s.width = width;
    old.dispose();
  }

  /** Reads the shares without making the picture wait. */
  async survey(s: Surface): Promise<{ cover: Cover; towns: V3[] }> {
    this.draw(this.count, this.counted, s.maps);
    const px = new Uint8Array(32 * 32 * 4);
    await this.gl.readRenderTargetPixelsAsync(this.counted, 0, 0, 32, 32, px);
    const cover: Cover = { city: 0, forest: 0, ice: 0, plague: 0, molten: 0 }, towns: V3[] = [];
    let all = 0;
    for (let y = 0; y < 16; y++) for (let x = 0; x < 32; x++) {
      const up = ((y + 0.5) / 16) * Math.PI, w = Math.sin(up), i = (y * 32 + x) * 4, j = i + 16 * 32 * 4, a = ((x + 0.5) / 32 - 0.5) * 2 * Math.PI;
      all += w;
      cover.forest += (px[i] / 255) * w; cover.city += (px[i + 1] / 255) * w; cover.ice += (px[i + 2] / 255) * w; cover.plague += (px[i + 3] / 255) * w; cover.molten += (px[j] / 255) * w;
      if (px[i + 1] > 14) towns.push([Math.cos(a) * w, Math.cos(up), Math.sin(a) * w]);
    }
    for (const k of Object.keys(cover) as (keyof Cover)[]) cover[k] /= all;
    return { cover, towns };
  }

  /** The share that is left in every cell of the count, 128 for all of it. */
  async census(s: Surface, b: Body): Promise<Uint8Array> {
    this.about(this.left, b);
    this.draw(this.left, this.lefts, s.maps);
    const px = new Uint8Array(GRID * (GRID / 2) * 4);
    await this.gl.readRenderTargetPixelsAsync(this.lefts, 0, 0, GRID, GRID / 2, px);
    return px;
  }

  async read(s: Surface, width: number): Promise<[Uint16Array, Uint16Array]> {
    const small = this.duplicate(s.maps, width, false, -1, s.real), out: Uint16Array[] = [];
    for (const i of [0, 1]) {
      const px = new Uint16Array(width * (width / 2) * 4);
      await this.gl.readRenderTargetPixelsAsync(small, 0, 0, width, width / 2, px, undefined, i);
      out.push(px);
    }
    small.dispose();
    return [out[0], out[1]];
  }

  load(s: Surface, data: [Uint16Array, Uint16Array], width: number): void {
    const texture = (d: Uint16Array) => {
      const t = new THREE.DataTexture(d as Uint16Array<ArrayBuffer>, width, width / 2, THREE.RGBAFormat, THREE.HalfFloatType);
      t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = THREE.RepeatWrapping; t.needsUpdate = true;
      return t;
    };
    const [a, b] = data.map(texture);
    this.compare(1, s.real);
    this.copy.uniforms.mapA.value = a; this.copy.uniforms.mapB.value = b;
    this.draw(this.copy, s.maps);
    a.dispose(); b.dispose();
  }
}

export const sizes = () => (quality.phone ? { near: 1024, far: 512, moon: 256 } : { near: 2048, far: 1024, moon: 512 });

export class Surface {
  maps: THREE.WebGLRenderTarget;
  changed = false;
  owed = 0;
  cover: Cover = { city: 0, forest: 0, ice: 0, plague: 0, molten: 0 };
  towns: V3[] = [];
  /** People per country, and what is left of each cell they were counted from. Only for the real Earth. */
  people?: Float64Array;
  left?: Uint8Array;
  /** Set when it wears a measured map. */
  real?: string;
  constructor(public width: number) { this.maps = targetFor(width); }
  dispose(): void { this.maps.dispose(); }
}
