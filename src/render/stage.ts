import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { makeBody, type Biome, type Body } from '../sim/body';
import { add, clamp, dot, len, mix, mul, sub, toLocal, toWorld, unit, type V3 } from '../sim/vec';
import { shaded, SHIELD, type World } from '../sim/world';
import { atlas } from './atlas';
import { beltMesh, borderLines, saucers, shieldLook, type Saucer } from './craft';
import { Effects } from './effects';
import { noiseTexture, quality, shared } from './glsl';
import { gasLook, holeLook, ringLook, skyLook, starLook } from './heavens';
import { ball, planetLook, type LightUniforms } from './planet';
import { Wreck } from './shatter';
import { Painter, seaLevel, sizes, Surface } from './surface';

interface Visual { group: THREE.Group; looks: THREE.ShaderMaterial[]; body?: THREE.Mesh; clouds?: THREE.Mesh; air?: THREE.Mesh; ring?: THREE.Mesh; surface?: Surface; level: number; belts: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>[]; dome?: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; borders?: THREE.LineSegments<THREE.BufferGeometry, THREE.ShaderMaterial>; inner?: THREE.LineSegments<THREE.BufferGeometry, THREE.ShaderMaterial> }
export type Tint = 'auto' | 'none' | 'density' | 'lost' | 'ill' | 'income';
const HUES: Record<string, V3> = { ill: [0.75, 0.05, 0.03], lost: [0.85, 0.24, 0.03], density: [0.55, 0.1, 0.5], income: [0.08, 0.42, 0.2] };
export interface Hit { body: Body; local: V3; world: V3; away: number }

const AIR: Record<Biome, V3> = { earth: [0.24, 0.54, 1], desert: [0.95, 0.6, 0.36], ice: [0.5, 0.78, 1], lava: [0.9, 0.36, 0.14], bare: [0.6, 0.7, 0.9] };
const BIOMES: Biome[] = ['earth', 'desert', 'ice', 'lava', 'bare'];
/** The dead of the cities that were hit, by country. */
export function struck(b: Body): Map<number, number> { const m = new Map<number, number>(); for (const s of b.strikes) { const c = atlas.earth?.cities[s.city]?.country; if (c) m.set(c, (m.get(c) ?? 0) + s.dead); } return m; }

/** How long a hurricane lasts in seconds, and how fast a tsunami runs in radians a second. */
export const STORM = 40, WAVE = 0.17;
/** Hurricanes drift west and away from the equator. */
export function stormAt(s: { at: V3; time: number }, now: number): V3 {
  const t = Math.max(0, now - s.time), a = Math.atan2(s.at[2], s.at[0]) + t * 0.016, up = Math.asin(clamp(s.at[1], -1, 1)), b = clamp(up + (up < 0 ? -1 : 1) * t * 0.007, -1.2, 1.2);
  return [Math.cos(a) * Math.cos(b), Math.sin(b), Math.sin(a) * Math.cos(b)];
}
const Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

export class Stage {
  readonly gl: THREE.WebGLRenderer;
  readonly painter: Painter;
  readonly effects: Effects;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(42, 1, 0.01, 9000);
  /** What the camera looks at, in the world. Everything is drawn relative to it, so numbers stay small. */
  origin: V3 = [0, 0, 0];
  focus = 0;
  yaw = 0.6; pitch = 0.32; dist = 8;
  wantYaw = 0.6; wantPitch = 0.32; wantDist = 8;
  shake = 0;
  flash = 0;
  /** What the map of the Earth shows. */
  layers = { borders: true, names: true, noon: false, tint: 'auto' as Tint, orbits: true, labels: true, spinCamera: false };
  /** One row: a value to colour each country by, and the share of its people that a disease took. */
  readonly facts = new THREE.DataTexture(new Uint8Array(256 * 4), 256, 1, THREE.RGBAFormat);
  /** Number of the country that is lit up. */
  chosen = 0;
  /** A place on the globe in view that the camera stays above. */
  above: V3 | null = null;
  /** Where rocks struck a shield: body, direction and time. */
  blocked: { body: number; at: V3; time: number }[] = [];
  private visitors = saucers();
  private noon = 0;
  private slide: V3 = [0, 0, 0];
  private pace = 3.2;
  private going: V3 = [0, 0, 0];
  /** Ground read from a save, waiting for its body to be drawn. */
  readonly waiting = new Map<number, { data: [Uint16Array, Uint16Array]; width: number }>();
  private visuals = new Map<number, Visual>();
  private kept: { id: number; time: number; maps: THREE.WebGLRenderTarget }[] = [];
  private keptAt = new Map<number, number>();
  private wrecks: Wreck[] = [];
  private balls: THREE.BufferGeometry[];
  private flat = new THREE.RingGeometry(1.34, 2.32, 128, 1).rotateX(-Math.PI / 2);
  private rocks: THREE.InstancedMesh;
  private orbits = new THREE.Group();
  readonly path: THREE.Line;
  private composer: EffectComposer;
  private view!: RenderPass;
  private bloom: UnrealBloomPass;
  private busy = false;
  private asked = 0;
  private slow = 0;
  private scale = 1;
  private calm = 0;
  private patience = 3;
  private size: [number, number] = [1, 1];

  constructor(readonly canvas: HTMLCanvasElement) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    const touch = matchMedia('(pointer: coarse)').matches, soft = /swiftshader|llvmpipe|basic render/i.test(this.name());
    quality.phone = touch || soft; quality.octaves = soft ? 2 : touch ? 4 : 5;
    this.scale = soft ? 0.4 : 1;
    shared.noise3.value = noiseTexture();
    this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    this.gl.toneMappingExposure = 1.05;
    this.painter = new Painter(this.gl);
    this.balls = (quality.phone ? [110, 44, 14] : [200, 64, 18]).map(ball);
    const sky = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), skyLook());
    sky.frustumCulled = false; sky.renderOrder = -10;
    const cube = new THREE.WebGLCubeRenderTarget(quality.phone ? 512 : 1024, { type: THREE.HalfFloatType });
    const cubeCam = new THREE.CubeCamera(0.1, 10, cube), alone = new THREE.Scene();
    alone.add(sky); cubeCam.update(this.gl, alone);
    shared.sky.value = cube.texture;
    this.scene.add(sky, this.orbits);
    this.effects = new Effects();
    this.scene.add(this.effects.group);
    this.rocks = this.makeRocks();
    this.path = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(240 * 3), 3)), new THREE.LineBasicMaterial({ color: 0xff7a3c, transparent: true, opacity: 0.9, depthTest: false }));
    this.path.visible = false; this.path.frustumCulled = false;
    this.scene.add(this.rocks, this.path, this.visitors);
    this.composer = new EffectComposer(this.gl, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: soft ? 0 : quality.phone ? 2 : 4 }));
    this.view = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.view);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.2, 0.55, 0.95);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.resize();
  }

  /** Draws everything once out of sight, so the first explosion does not stop the picture while its shader is built. */
  warm(): void {
    const w = this.gl.getPixelRatio();
    this.gl.setPixelRatio(0.1); this.composer.setPixelRatio(0.1);
    const looks = planetLook(), s = new Surface(64), b = makeBody('rock', { id: -1, radius: 1e-4 });
    looks.ground.uniforms.mapA.value = s.maps.textures[0]; looks.ground.uniforms.mapB.value = s.maps.textures[1];
    this.painter.begin(s, b); this.painter.paint(s, b, { at: [1, 0, 0], size: 0.1, shape: 'soft' }); this.painter.age(s, b, 0.1);
    this.wreck = new Wreck(looks.ground, 0, [0, 0, 0], [0, 0, 0], 1e-4, [1, 0, 0], 1, 1, s.maps);
    this.wreck.update(1);
    const gas = gasLook(), star = starLook(), rest = [looks.ground, looks.clouds, looks.air, gas, star.face, star.flames, holeLook(this.steps), ringLook(), shieldLook()].map((m) => { const o = new THREE.Mesh(this.balls[2], m); o.scale.setScalar(1e-4); o.frustumCulled = false; return o; });
    this.camera.position.set(0, 0, 5); this.camera.updateMatrixWorld();
    const small = (['rocks', 'satellites', 'mirrors'] as const).map((kind) => beltMesh({ kind, r: 1e-4, wide: 0, count: 2, seed: 1 }, 1)), lines = borderLines({ countries: [], cities: [], borders: [[0, 0, 1, 1]], inner: [] });
    lines.scale.setScalar(1e-4); lines.material.uniforms.mapA.value = s.maps.textures[0]; rest.push(...small, lines as unknown as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>);
    this.visitors.count = 1; this.visitors.setMatrixAt(0, new THREE.Matrix4().makeScale(1e-4, 1e-4, 1e-4));
    this.scene.add(this.wreck.mesh, ...rest); this.effects.show(true); this.rocks.count = 1; this.path.visible = true;
    this.composer.render(0);
    // Reading a point back waits until the card is really done.
    this.gl.getContext().readPixels(0, 0, 1, 1, 0x1908, 0x1401, new Uint8Array(4));
    this.visitors.count = 0; this.scene.remove(this.wreck.mesh, ...rest); this.effects.show(false); this.path.visible = false;
    this.gl.setPixelRatio(w); this.resize();
  }
  /** The same for a scene of its own: everything in it is drawn once, very small, also what is hidden for now. */
  warmScene(scene: THREE.Scene, camera: THREE.Camera): void {
    const hidden: THREE.Object3D[] = [], w = this.gl.getPixelRatio();
    scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
    this.gl.setPixelRatio(0.1); this.composer.setPixelRatio(0.1);
    this.view.scene = scene; this.view.camera = camera;
    this.composer.render(0);
    this.gl.getContext().readPixels(0, 0, 1, 1, 0x1908, 0x1401, new Uint8Array(4));
    this.view.scene = this.scene; this.view.camera = this.camera;
    for (const o of hidden) o.visible = false;
    this.gl.setPixelRatio(w); this.resize();
  }
  /** Kept for good: the card forgets a shader when nothing uses it. */
  private wreck?: Wreck;
  private get steps(): number { return quality.octaves < 3 ? 40 : quality.phone ? 80 : 130; }

  name(): string {
    const gl = this.gl.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info');
    return info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
  }

  private makeRocks(): THREE.InstancedMesh {
    const g = new THREE.IcosahedronGeometry(1, 2), p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(p, i), k = 0.78 + 0.22 * Math.sin(v.x * 3.1 + 1) * Math.cos(v.y * 2.7) + 0.13 * Math.sin(v.z * 6.3 + v.x * 4);
      p.setXYZ(i, v.x * k, v.y * k * 0.8, v.z * k);
    }
    g.computeVertexNormals();
    const m = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({
      uniforms: { star: { value: new THREE.Vector3() }, light: { value: new THREE.Vector3(1, 1, 1) } },
      vertexShader: `varying vec3 vN, vS; varying vec3 vC; uniform vec3 star; void main() { vC = instanceColor; vec4 p = modelMatrix * instanceMatrix * vec4(position, 1.); vN = normalize(mat3(instanceMatrix) * normal); vS = normalize(star - p.xyz); gl_Position = projectionMatrix * viewMatrix * p; }`,
      fragmentShader: `varying vec3 vN, vS; varying vec3 vC; uniform vec3 light; void main() { vec3 c = mix(vec3(.3, .26, .22), vec3(.6, .75, .9), vC.g) * max(0., dot(normalize(vN), vS)) * light * 1.3 + vec3(.004); c += mix(vec3(1.1, .16, .02), vec3(3.6, 1.7, .5), vC.r) * vC.r * (.6 + .4 * vN.y); gl_FragColor = vec4(c, 1.); }`,
    }), 512);
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(512 * 3), 3);
    m.frustumCulled = false; m.count = 0;
    return m;
  }

  resize(): void {
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight;
    this.size = [w, h];
    const most = Math.min(devicePixelRatio || 1, quality.phone ? 2 : 2) * this.scale;
    this.gl.setPixelRatio(most); this.gl.setSize(w, h, false);
    this.composer.setPixelRatio(most); this.composer.setSize(w, h);
    this.bloom.setSize((w * most) / 2, (h * most) / 2);
    this.camera.aspect = w / h;
    // The controls sit at the bottom, so the middle of the picture is a little higher.
    this.camera.setViewOffset(w, h, 0, h < 480 ? h * 0.12 : 34, w, h);
    this.camera.updateProjectionMatrix();
  }

  // ---- bodies -------------------------------------------------------------

  private make(b: Body): Visual {
    const group = new THREE.Group(), v: Visual = { group, looks: [], level: -1, belts: [] };
    if (b.kind === 'rock') {
      const l = planetLook(), size = sizes();
      v.looks = [l.ground, l.clouds, l.air];
      v.body = new THREE.Mesh(this.balls[1], l.ground);
      v.clouds = new THREE.Mesh(this.balls[1], l.clouds); v.air = new THREE.Mesh(this.balls[2], l.air);
      v.clouds.renderOrder = 2; v.air.renderOrder = 3;
      group.add(v.body, v.clouds, v.air);
      const cap = atlas.get(b.real)?.cap;
      // A measured world keeps the size of its map, near or far.
      v.surface = new Surface(cap ? cap.image.width : b.id === this.focus ? size.near : b.moon ? size.moon : size.far);
      if (cap) v.surface.real = b.real;
      const was = this.kept.filter((k) => k.id === b.id && k.time >= shared.time.value)[0];
      const saved = this.waiting.get(b.id);
      if (saved) { this.painter.load(v.surface, saved.data, saved.width); this.waiting.delete(b.id); }
      else if (was) this.painter.put(was.maps, v.surface);
      else this.painter.begin(v.surface, b);
    } else if (b.kind === 'gas') {
      const m = gasLook(); v.looks = [m]; v.body = new THREE.Mesh(this.balls[1], m); group.add(v.body);
    } else if (b.kind === 'star') {
      const l = starLook(); v.looks = [l.face, l.flames]; v.body = new THREE.Mesh(this.balls[1], l.face);
      const f = new THREE.Mesh(this.balls[2], l.flames); f.renderOrder = 1; group.add(v.body, f);
    } else {
      const m = holeLook(this.steps); v.looks = [m]; v.body = new THREE.Mesh(this.balls[2], m); v.body.renderOrder = 1; group.add(v.body);
    }
    if (b.real === 'earth' && atlas.earth && v.surface) { v.borders = borderLines(atlas.earth); v.inner = borderLines(atlas.earth, atlas.earth.inner); group.add(v.borders, v.inner); }
    if (b.kind === 'rock' || b.kind === 'gas') { const m = ringLook(); v.looks.push(m); v.ring = new THREE.Mesh(this.flat, m); v.ring.renderOrder = 2; group.add(v.ring); }
    this.scene.add(group);
    this.visuals.set(b.id, v);
    return v;
  }

  private drop(id: number, v: Visual): void {
    this.scene.remove(v.group);
    for (const m of v.looks) m.dispose();
    for (const o of [...v.belts, v.borders, v.inner]) if (o) { this.scene.remove(o); o.geometry.dispose(); o.material.dispose(); }
    v.surface?.dispose();
    this.visuals.delete(id);
  }

  surface(id: number): Surface | undefined { return this.visuals.get(id)?.surface; }

  /** Throws everything away, for a new world. */
  clear(): void {
    for (const [id, v] of [...this.visuals]) this.drop(id, v);
    for (const w of this.wrecks) { this.scene.remove(w.mesh); w.dispose(); }
    for (const k of this.kept) k.maps.dispose();
    this.wrecks = []; this.kept = []; this.keptAt.clear(); this.going = [0, 0, 0]; this.waiting.clear(); this.blocked = []; this.above = null; this.chosen = 0;
    this.effects.forget(-1e7);
  }

  // ---- going back ---------------------------------------------------------

  /** Remembers how a world looked before it is changed. */
  remember(id: number, now: number, always = false): void {
    const s = this.surface(id);
    if (!s || (!always && now - (this.keptAt.get(id) ?? -99) < 1.5)) return;
    this.keptAt.set(id, now);
    this.kept.push({ id, time: now, maps: this.painter.keep(s, quality.phone ? 512 : 1024) });
    const most = quality.phone ? 14 : 30;
    while (this.kept.length > most || (this.kept.length && now - this.kept[0].time > 62)) this.kept.shift()!.maps.dispose();
  }

  /** Puts the ground back to how it was at `time`. */
  recall(time: number): void {
    const done = new Set<number>();
    for (const k of this.kept) {
      const s = this.surface(k.id);
      if (k.time < time || done.has(k.id)) continue;
      if (s) this.painter.put(k.maps, s);
      done.add(k.id);
    }
  }

  /** What was going to happen after `time` will not. */
  forget(time: number): void {
    this.kept = this.kept.filter((k) => { if (k.time > time) k.maps.dispose(); return k.time <= time; });
    this.keptAt.clear();
    this.wrecks = this.wrecks.filter((w) => { if (w.born > time) { this.scene.remove(w.mesh); w.dispose(); } return w.born <= time; });
    this.blocked = this.blocked.filter((h) => h.time <= time);
    this.effects.forget(time);
  }

  shatter(b: Body, dir: V3, force: number, now: number, cut = false): void {
    const v = this.visuals.get(b.id);
    if (!v?.surface) return;
    this.remember(b.id, now, true);
    const w = new Wreck(v.looks[0], now, [...b.pos], [...b.vel], b.radius, toLocal(dir, b.tilt, b.angle), force, b.seed, this.painter.duplicate(v.surface.maps, Math.min(1024, v.surface.width)), cut ? toLocal(this.across(dir), b.tilt, b.angle) : undefined);
    w.mesh.quaternion.copy(this.turned(b));
    this.wrecks.push(w); this.scene.add(w.mesh);
    if (this.wrecks.length > 5) { const old = this.wrecks.shift()!; this.scene.remove(old.mesh); old.dispose(); }
  }

  /** The way a cut opens: to the side of the screen, square to the blow. */
  private across(dir: V3): V3 {
    const side = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion), d = new THREE.Vector3(...dir);
    return side.addScaledVector(d, -side.dot(d)).normalize().toArray() as V3;
  }

  private turned(b: Body): THREE.Quaternion {
    return new THREE.Quaternion().setFromAxisAngle(Z, b.tilt).multiply(new THREE.Quaternion().setFromAxisAngle(Y, b.angle));
  }

  // ---- camera -------------------------------------------------------------

  /** Moves over to a body without a jump. */
  look(b: Body, dist?: number): void {
    const from = this.origin;
    if (this.focus !== b.id) { this.above = null; this.chosen = 0; }
    this.slide = sub(from, b.pos);
    // However far it is, the trip takes about two seconds.
    this.pace = Math.max(3.2, Math.log(len(this.slide) / (b.radius * 0.03) + 1) / 1.9);
    if (this.focus !== b.id) {
      const old = this.surface(this.focus);
      if (old) this.painter.resize(old, sizes().far);
      this.focus = b.id;
      const s = this.surface(b.id);
      if (s) this.painter.resize(s, sizes().near);
    }
    this.wantDist = dist ?? b.radius * (b.kind === 'hole' ? 13 : b.ring > 0.1 ? 6.4 : 4.4) * (this.camera.aspect < 0.8 ? 1.45 : 1);
  }

  private aim(world: World, dt: number, past: number): void {
    const b = world.get(this.focus), ease = 1 - Math.exp(-dt * 7);
    if (b) { this.slide = mul(this.slide, Math.exp(-dt * this.pace)); this.origin = add(b.pos, this.slide); this.going = [...b.vel]; }
    // When the world in view breaks, stay with what is left of it.
    else this.origin = add(this.origin, mul(this.going, past));
    const least = b ? b.radius * (b.kind === 'hole' ? 2.4 : b.kind === 'star' ? 1.5 : 1.16) : 2;
    this.wantDist = clamp(this.wantDist, least, 2400);
    if (b && this.above) {
      const d = toWorld(this.above, b.tilt, b.angle), turn = Math.PI * 2, want = Math.atan2(d[0], d[2]);
      this.wantYaw += ((((want - this.wantYaw) % turn) + turn * 1.5) % turn) - turn / 2;
      // The land stands higher than the controls on a phone, so look a little below it.
      this.wantPitch = Math.asin(clamp(d[1], -1, 1));
    } else if (b && b.kind === 'rock' && this.dist < b.radius * 2.6) {
      // Close to the ground you turn with it.
      const by = b.spin * past * clamp((2.6 - this.dist / b.radius) * 1.4); this.wantYaw += by; this.yaw += by;
    }
    // A country that is visited at night gets some light.
    if (this.layers.spinCamera && !this.above) { this.wantYaw += dt * 0.06; this.yaw += dt * 0.06; }
    this.noon = mix(this.noon, this.layers.noon ? 1 : this.above && this.chosen ? 0.4 : 0, ease);
    this.wantPitch = clamp(this.wantPitch, -1.5, 1.5);
    this.yaw += (this.wantYaw - this.yaw) * ease; this.pitch += (this.wantPitch - this.pitch) * ease;
    this.dist *= (this.wantDist / this.dist) ** ease;
    this.shake = Math.max(0, this.shake - dt * 1.6);
    const k = this.shake ** 2 * 0.02, t = performance.now() / 1000, c = Math.cos(this.pitch);
    this.camera.position.set(Math.sin(this.yaw) * c, Math.sin(this.pitch), Math.cos(this.yaw) * c).multiplyScalar(this.dist);
    this.camera.near = Math.max(0.004, (this.dist - (b?.radius ?? 0) * 1.1) * 0.08);
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(0, 0, 0);
    this.camera.rotateX(Math.sin(t * 47) * k); this.camera.rotateY(Math.sin(t * 39 + 2) * k); this.camera.rotateZ(Math.sin(t * 31 + 4) * k);
    this.camera.updateMatrixWorld();
  }

  private ray(x: number, y: number): { from: V3; dir: V3 } {
    const v = new THREE.Vector3((x / this.size[0]) * 2 - 1, 1 - (y / this.size[1]) * 2, 0.5).unproject(this.camera).sub(this.camera.position).normalize();
    return { from: add(this.origin, this.camera.position.toArray() as V3), dir: v.toArray() as V3 };
  }

  /** The body under a point of the screen. Small ones get a finger's width of help when `near` is given. */
  pick(world: World, x: number, y: number, near = 0): Hit | undefined {
    const { from, dir } = this.ray(x, y), pixel = this.pixel();
    let best: Hit | undefined, least = Infinity;
    for (const b of world.bodies) {
      const to = sub(b.pos, from), along = dot(to, dir);
      if (along < 0) continue;
      const off = sub(mul(dir, along), to), d = len(off), r = b.radius;
      if (d < r) {
        const away = along - Math.sqrt(r * r - d * d);
        if (away >= least) continue;
        const world_ = unit(sub(add(from, mul(dir, away)), b.pos));
        least = away; best = { body: b, world: world_, local: toLocal(world_, b.tilt, b.angle), away };
      } else if (near && d < r + near * pixel * along && along + 1e5 + d < least) {
        const world_ = unit(off);
        least = along + 1e5 + d; best = { body: b, world: world_, local: toLocal(world_, b.tilt, b.angle), away: along };
      }
    }
    return best;
  }

  /** True when another body stands in front of this one. */
  covered(world: World, b: Body): boolean {
    const from = add(this.origin, this.camera.position.toArray() as V3), to = sub(b.pos, from), far = len(to), dir = unit(to);
    return world.bodies.some((o) => { if (o === b) return false; const c = sub(o.pos, from), along = dot(c, dir); return along > 0 && along < far && len(sub(mul(dir, along), c)) < o.radius; });
  }

  /** True when a place is not behind the globe it belongs to. */
  inSight(at: V3, b: Body): boolean {
    const from = add(this.origin, this.camera.position.toArray() as V3), to = sub(at, from), far = len(to), dir = unit(to), c = sub(b.pos, from), along = dot(c, dir);
    return along > far || len(sub(mul(dir, along), c)) > b.radius;
  }

  /** The place on the plane of the orbits under a point of the screen. */
  plane(x: number, y: number, height = 0): V3 | undefined {
    const { from, dir } = this.ray(x, y), t = (height - from[1]) / dir[1];
    if (!Number.isFinite(t) || t < 0 || t > 6000) return undefined;
    return add(from, mul(dir, t));
  }

  /** Where a place in the world is on the screen, and how many pixels one unit is there. */
  project(at: V3): { x: number; y: number; scale: number } | undefined {
    const p = new THREE.Vector3(...sub(at, this.origin)), v = p.clone().applyMatrix4(this.camera.matrixWorldInverse);
    if (v.z > -this.camera.near) return undefined;
    const n = p.project(this.camera);
    return { x: ((n.x + 1) / 2) * this.size[0], y: ((1 - n.y) / 2) * this.size[1], scale: 1 / (this.pixel() * -v.z) };
  }

  pixel(): number { return (2 * Math.tan((this.camera.fov * Math.PI) / 360)) / this.size[1]; }

  // ---- drawing ------------------------------------------------------------

  private light(b: Body, v: Visual, world: World): void {
    const local = (w: V3) => mul(toLocal(w, b.tilt, b.angle), 1 / b.radius), eye = add(this.origin, this.camera.position.toArray() as V3);
    const stars = world.bodies.filter((s) => s.kind === 'star' && s !== b).map((s) => ({ s, d: Math.max(1, len(sub(s.pos, b.pos))) })).map((o) => ({ ...o, flux: (o.s.lum * (1 - shaded(o.s)) * 12100) / (o.d * o.d) })).sort((p, q) => q.flux - p.flux).slice(0, 2);
    const eyeL = local(sub(eye, b.pos));
    for (const m of v.looks) {
      (m.uniforms.eye?.value as THREE.Vector3 | undefined)?.set(...eyeL);
      const u = m.uniforms as unknown as LightUniforms;
      if (!u.sun) continue;
      u.pixel.value = this.pixel() / (this.gl.getPixelRatio() || 1);
      u.ring.value = b.ring;
      for (let i = 0; i < 2; i++) {
        const o = stars[i];
        if (!o) { u.glow.value[i].set(0, 0, 0); continue; }
        u.sun.value[i].set(...unit(toLocal(sub(o.s.pos, b.pos), b.tilt, b.angle)));
        const k = Math.min(2.3, o.flux ** 0.3) * 1.15 * (1 + this.flash * 5);
        u.glow.value[i].set(mix(1, o.s.tint[0], 0.35) * k, mix(1, o.s.tint[1], 0.35) * k, mix(1, o.s.tint[2], 0.35) * k);
      }
      let n = 0;
      if (stars[0]) for (const o of world.bodies) {
        if (o === b || o.kind === 'star' || o.kind === 'hole' || n > 2) continue;
        const to = sub(o.pos, b.pos), s = unit(sub(stars[0].s.pos, b.pos)), t = dot(to, s);
        if (t > 0 && t < stars[0].d && len(sub(to, mul(s, t))) < (o.radius + b.radius) * 1.3) u.shade.value[n++].set(...local(to), o.radius / b.radius);
      }
      while (n < 3) u.shade.value[n++].w = 0;
    }
  }

  private dress(b: Body, v: Visual, world: World, now: number): void {
    v.group.position.set(...sub(b.pos, this.origin));
    v.group.quaternion.copy(this.turned(b));
    v.group.scale.setScalar(b.radius);
    const away = v.group.position.distanceTo(this.camera.position), tall = b.radius / (away * this.pixel()), level = tall > 130 ? 0 : tall > 16 ? 1 : 2;
    if (level !== v.level && v.body && b.kind !== 'hole') { v.level = level; v.body.geometry = this.balls[level]; if (v.clouds) v.clouds.geometry = this.balls[Math.max(1, level)]; }
    if (v.ring) { v.ring.visible = b.ring > 0.01; (v.ring.material as THREE.ShaderMaterial).uniforms.tint.value.set(...(b.ringTint ?? [0.8, 0.7, 0.6])); }
    this.light(b, v, world);
    const u = v.looks[0].uniforms;
    if (v.surface) {
      const wet = clamp(b.water * 1.6) * clamp(1 - Math.max(0, b.temp - 60) / 80), s = v.surface;
      u.mapA.value = s.maps.textures[0]; u.mapB.value = s.maps.textures[1];
      u.sea.value = seaLevel(b.water); u.texel.value = (2 * Math.PI) / s.width; u.air.value = b.air; u.temp.value = b.temp; u.biome.value = BIOMES.indexOf(b.biome);
      u.tint.value.set(...b.tint); u.airTint.value.set(...(b.sky ?? AIR[b.biome])); u.fleece.value.set(...(b.clouds ?? [1, 1, 1])); u.dust.value = clamp(b.dust); u.drift.value = (now * 0.007) % (Math.PI * 2);
      u.cover.value = b.air < 0.03 ? 0 : clamp((b.air * (0.15 + wet + Math.max(0, b.air - 0.75) * 1.2) * (b.real === 'earth' ? 0.95 : 1.25) + (b.biome === 'lava' ? 0.25 : 0)) * b.cloudy, 0, 1.6) + b.dust * 0.7;
      const chart = atlas.get(b.real);
      u.cap.value = chart?.cap ?? null; u.photo.value = chart?.photo ?? null; u.real.value = chart?.cap ? 1 : 0; u.wide.value = chart?.wide ?? 1; u.ids.value = atlas.ids ?? null;
      u.chosen.value = b.real === 'earth' && b.id === this.focus && atlas.ids ? this.chosen : 0; u.noon.value = b.id === this.focus ? this.noon : 0;
      const tint = this.tint(b); u.facts.value = this.facts; u.tone.value = b.real === 'earth' && atlas.ids && b.id === this.focus ? (tint === 'none' ? 1 : 2) : 0; u.hue.value.set(...(HUES[tint] ?? [0, 0, 0]));
      u.dye.value.set(...(b.dye ?? [0, 0, 0]), b.dye ? 1 : 0); u.brine.value.set(...(b.sea ?? [0, 0, 0]), b.sea ? 1 : 0);
      for (let i = 0; i < 3; i++) {
        const o = b.storms[b.storms.length - 1 - i], w = b.waves[b.waves.length - 1 - i], old = o ? now - o.time : -1, run = w ? (now - w.time) * WAVE : -1;
        if (o && old >= 0 && old < STORM) u.storm.value[i].set(...stormAt(o, now), clamp(old / 2.5) * clamp((STORM - old) / 5)); else u.storm.value[i].w = 0;
        if (w && run >= 0 && run < 1.5) u.swell.value[i].set(...w.at, Math.max(0.001, run)); else u.swell.value[i].w = 0;
      }
      if (v.inner) { v.inner.visible = this.layers.borders && tall > 700; const l = v.inner.material.uniforms; l.mapA.value = s.maps.textures[0]; l.sea.value = u.sea.value; l.strong.value = clamp((tall - 700) / 900) * 0.26; l.eye.value.copy(u.eye.value); }
      if (v.borders) {
        v.borders.visible = this.layers.borders && tall > 60; const l = v.borders.material.uniforms;
        l.mapA.value = s.maps.textures[0]; l.sea.value = u.sea.value; l.strong.value = clamp((tall - 60) / 500) * 0.55; l.eye.value.copy(u.eye.value);
      }
      v.clouds!.visible = (u.cover.value > 0.02 || b.storms.some((o) => now >= o.time && now - o.time < STORM)) && level < 2; v.air!.visible = b.air > 0.02;
      // All three share one set of values.
      for (const m of v.looks.slice(1, 3)) for (const k of Object.keys(u)) if (k !== 'at' && m.uniforms[k]) m.uniforms[k].value = u[k].value;
    } else if (b.kind === 'gas') {
      u.tint.value.set(...b.tint); u.seed.value = b.seed % 40; u.photo.value = atlas.get(b.real)?.photo ?? null; u.real.value = u.photo.value ? 1 : 0; u.heat.value = clamp((b.temp - 500) / 1500);
      (u.scars.value as THREE.Vector4[]).forEach((s, i) => { const o = b.scars[b.scars.length - 1 - i], age = o ? now - o.time : 999; if (o && age >= 0) s.set(o.at[0] * o.size, o.at[1] * o.size, o.at[2] * o.size, Math.max(0, 1 - age / 90)); else s.w = 0; });
    } else if (b.kind === 'star') { for (const m of v.looks) { m.uniforms.tint.value.set(...b.tint); m.uniforms.fury.value = b.scars.reduce((s, o) => s + o.size * Math.exp(-Math.abs(now - o.time) / 2.5), 0); } }
    else { u.fed.value = b.scars.reduce((s, o) => s + o.size * Math.exp(-Math.abs(now - o.time) / 5), 0); (u.turn.value as THREE.Matrix3).setFromMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(v.group.quaternion)); }
  }

  /** What the countries are coloured by. A disease shows by itself. */
  tint(b: Body): Tint { return this.layers.tint === 'auto' ? (b.outbreak ? 'ill' : 'none') : this.layers.tint; }
  private colour(b: Body, now: Float64Array): void {
    const d = this.facts.image.data as Uint8Array, tint = this.tint(b), o = b.outbreak;
    for (const c of atlas.earth!.countries) {
      const v = tint === 'ill' ? (o ? Math.max((o.ill[c.id] / Math.max(1e-6, 1 - o.dead[c.id])) ** 0.35, o.dead[c.id]) : 0) : tint === 'lost' ? 1 - now[c.id] / Math.max(1, c.people) : tint === 'density' ? Math.log10(1 + now[c.id] / Math.max(1, c.area)) / 3 : tint === 'income' ? clamp((c.income ?? 0) / 60000) ** 0.6 : 0;
      d[c.id * 4] = clamp(v) * 255; d[c.id * 4 + 1] = (o?.dead[c.id] ?? 0) * 255;
    }
    this.facts.needsUpdate = true;
  }

  /** Belts, shields and rings that a body has beside itself. */
  private extras(b: Body, v: Visual, world: World, now: number): void {
    const want = b.belts.map((o) => `${o.kind} ${o.seed} ${o.r}`).join();
    if (v.group.userData.belts !== want) {
      for (const o of v.belts) { this.scene.remove(o); o.geometry.dispose(); o.material.dispose(); }
      v.belts = b.belts.map((o) => beltMesh(o, b.mass)); v.group.userData.belts = want;
      if (v.belts.length) this.scene.add(...v.belts);
    }
    const sun = world.bodies.find((s) => s.kind === 'star' && s !== b), pixel = this.pixel();
    v.belts.forEach((o, i) => {
      const belt = b.belts[i], u = o.material.uniforms, near = v.group.position.distanceTo(this.camera.position);
      o.position.copy(v.group.position); o.rotation.z = b.kind === 'star' ? 0 : b.tilt;
      o.visible = belt.kind !== 'satellites' || (near < belt.r * 40 && b.people > 0);
      u.pixel.value = pixel; u.light.value = b.kind === 'star' ? Math.min(1.6, b.lum ** 0.3) : sun ? 1 : 0.1;
      if (b.kind === 'star') u.sun.value.set(0, 0, 0); else if (sun) u.sun.value.set(...sub(sun.pos, b.pos)).applyAxisAngle(Z, -b.tilt);
    });
    const hits = this.blocked.filter((h) => h.body === b.id && now - h.time < 2 && now >= h.time).slice(-4), on = b.shield > 0 || hits.length > 0;
    if (on && !v.dome) { v.dome = new THREE.Mesh(this.balls[2], shieldLook()); v.dome.renderOrder = 4; v.looks.push(v.dome.material); v.group.add(v.dome); }
    if (!v.dome) return;
    v.dome.visible = on;
    const u = v.dome.material.uniforms; u.power.value = b.shield; u.at.value = SHIELD;
    (u.hits.value as THREE.Vector4[]).forEach((h, i) => { if (hits[i]) h.set(...hits[i].at, now - hits[i].time); else h.w = 99; });
  }

  /** Shows the visitors where they are now. */
  fly(list: Saucer[], world: World): void {
    const q = new THREE.Quaternion(), m = new THREE.Matrix4(), star = world.bodies.find((b) => b.kind === 'star');
    this.visitors.count = Math.min(40, list.length);
    list.slice(0, 40).forEach((s, i) => { q.setFromUnitVectors(Y, new THREE.Vector3(...s.up).normalize()); this.visitors.setMatrixAt(i, m.compose(new THREE.Vector3(...sub(s.at, this.origin)), q, new THREE.Vector3(s.size, s.size, s.size))); });
    this.visitors.instanceMatrix.needsUpdate = true;
    this.visitors.material.uniforms.sun.value.set(...sub(star?.pos ?? [0, 1e5, 0], this.origin));
  }

  /** Growth, cooling and weather, for the world in view more often than for the others. */
  private age(world: World, dt: number): void {
    if (dt <= 0) return;
    let turns = 2;
    for (const b of world.bodies) {
      const s = this.surface(b.id);
      if (!s) continue;
      s.owed += dt;
      if (s.owed < (b.id === this.focus ? 0.12 : 1) || turns-- <= 0) continue;
      this.painter.age(s, b, s.owed); s.owed = 0;
    }
  }

  private async survey(world: World): Promise<void> {
    if (this.busy) return;
    const rocks = world.bodies.filter((b) => this.surface(b.id));
    if (!rocks.length) return;
    this.busy = true;
    const b = this.asked % 2 && this.surface(this.focus) ? world.get(this.focus) : rocks[this.asked % rocks.length];
    this.asked++;
    try {
      const s = b && this.surface(b.id);
      if (s) { const r = await this.painter.survey(s); s.cover = r.cover; s.towns = r.towns; if (b.real === 'earth' && atlas.census) { s.left = await this.painter.census(s, b); s.people = atlas.census.count(s.left, b.outbreak?.dead, struck(b)); if (b.id === this.focus) this.colour(b, s.people); } }
    } finally { setTimeout(() => { this.busy = false; }, 120); }
  }

  private lines(world: World): void {
    // Orbits only matter from far away.
    const b = world.get(this.focus), far = clamp((this.dist / ((b?.radius ?? 2) * 14) - 1) * 0.5);
    this.orbits.visible = far > 0.01 && this.layers.orbits;
    if (!this.orbits.visible) return;
    const list = world.bodies.filter((o) => o.kind !== 'star' && o.kind !== 'hole');
    while (this.orbits.children.length < list.length) {
      const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(129 * 3), 3));
      const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xcdbfa8, transparent: true, depthWrite: false })); l.frustumCulled = false; this.orbits.add(l);
    }
    this.orbits.children.forEach((c, i) => {
      const line = c as THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>, o = list[i], lord = o && world.ruler(o.pos, o);
      line.visible = !!lord;
      if (!o || !lord) return;
      const r = sub(o.pos, lord.pos), v = sub(o.vel, lord.vel), m = lord.mass * world.rules.gravity, d = len(r), h = [r[1] * v[2] - r[2] * v[1], r[2] * v[0] - r[0] * v[2], r[0] * v[1] - r[1] * v[0]] as V3;
      const e = sub(mul([v[1] * h[2] - v[2] * h[1], v[2] * h[0] - v[0] * h[2], v[0] * h[1] - v[1] * h[0]], 1 / m), mul(r, 1 / d)), ecc = len(e), p = dot(h, h) / m;
      if (ecc > 0.96) { line.visible = false; return; }
      const x = ecc > 0.001 ? unit(e) : unit(r), n = unit(h), y: V3 = [n[1] * x[2] - n[2] * x[1], n[2] * x[0] - n[0] * x[2], n[0] * x[1] - n[1] * x[0]], arr = line.geometry.getAttribute('position');
      for (let k = 0; k <= 128; k++) { const a = (k / 128) * Math.PI * 2, q = p / (1 + ecc * Math.cos(a)), w = add(lord.pos, add(mul(x, q * Math.cos(a)), mul(y, q * Math.sin(a)))); arr.setXYZ(k, w[0] - this.origin[0], w[1] - this.origin[1], w[2] - this.origin[2]); }
      arr.needsUpdate = true;
      line.material.opacity = far * (o.moon ? 0.14 : 0.24);
    });
  }

  private stones(world: World, now: number): void {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), star = world.bodies.filter((b) => b.kind === 'star').sort((a, b) => b.lum - a.lum)[0], u = (this.rocks.material as THREE.ShaderMaterial).uniforms;
    u.star.value.set(...sub(star?.pos ?? [0, 1e5, 0], this.origin)); u.light.value.setScalar(star ? 1 + this.flash * 3 : 0.05);
    this.rocks.count = Math.min(512, world.rocks.length);
    world.rocks.slice(0, 512).forEach((r, i) => {
      q.setFromAxisAngle(new THREE.Vector3(Math.sin(r.seed * 40), Math.cos(r.seed * 70), Math.sin(r.seed * 90 + 1)).normalize(), (now - r.born) * (0.6 + r.seed * 2.5));
      const s = r.size * Math.min(1, r.kind === 'debris' ? Math.max(0, (150 - now + r.born) / 10) : 1);
      m.compose(new THREE.Vector3(...sub(r.pos, this.origin)), q, new THREE.Vector3(s, s, s));
      this.rocks.setMatrixAt(i, m); this.rocks.instanceColor!.setXYZ(i, r.heat, r.kind === 'comet' ? 1 : 0, 0);
    });
    this.rocks.instanceMatrix.needsUpdate = true; this.rocks.instanceColor!.needsUpdate = true;
  }

  /** One picture. `real` is the time since the last one, `past` the time in the world. */
  frame(world: World, real: number, past: number): void {
    const now = shared.time.value = world.time;
    for (const [id, v] of [...this.visuals]) if (!world.get(id)) { if (v.surface) this.remember(id, now, true); this.drop(id, v); }
    for (const b of world.bodies) if (!this.visuals.has(b.id)) this.make(b);
    this.flash = Math.max(0, this.flash - real * 0.8);
    this.aim(world, real, past);
    this.age(world, past);
    void this.survey(world);
    for (const b of world.bodies) { const v = this.visuals.get(b.id)!; this.dress(b, v, world, now); this.extras(b, v, world, now); }
    this.wrecks = this.wrecks.filter((w) => {
      const on = w.update(now), t = now - w.born, at = add(w.origin, mul(w.drift, t));
      w.mesh.position.set(...sub(at, this.origin));
      if (!on) { this.scene.remove(w.mesh); w.dispose(); return false; }
      const u = w.mesh.material.uniforms, q = w.mesh.quaternion.clone().invert(), star = world.bodies.find((b) => b.kind === 'star');
      u.eye.value.copy(this.camera.position).sub(w.mesh.position).applyQuaternion(q).divideScalar(w.radius);
      if (star) u.sun.value[0].set(...unit(sub(star.pos, at))).applyQuaternion(q); else u.glow.value[0].set(0, 0, 0);
      u.air.value = Math.max(0, u.air.value - past * 0.3); u.cover.value = 0; u.ring.value = 0; u.pixel.value = this.pixel();
      return true;
    });
    this.lines(world); this.stones(world, now);
    this.effects.update(now, this.origin, world.bodies, this.gl.domElement.height / (2 * Math.tan((this.camera.fov * Math.PI) / 360)));
    this.composer.render(real);
    this.steady(real);
  }

  /** Draws something else than space, with the same finish. */
  show(scene: THREE.Scene, camera: THREE.Camera, real: number, glare: number): void {
    this.view.scene = scene; this.view.camera = camera; this.gl.toneMappingExposure = glare;
    this.composer.render(real);
    this.view.scene = this.scene; this.view.camera = this.camera; this.gl.toneMappingExposure = 1.05;
    this.steady(real);
  }
  get screen(): [number, number] { return this.size; }

  /** Fewer pixels when the picture gets slow, more when there is room. */
  private steady(real: number): void {
    if (document.hidden || real > 0.25 || quality.octaves < 3) return;
    this.slow = mix(this.slow || real, real, 0.04);
    if (this.slow > 1 / 42 && this.scale > 0.5) { this.scale *= 0.85; this.slow = 1 / 60; this.calm = 0; this.patience = Math.min(120, this.patience * 2); this.resize(); }
    // Sharpen again after a quiet while, and wait longer each time it did not last.
    else if (this.slow < 1 / 54) { this.calm += real; if (this.calm > this.patience && this.scale < 1) { this.scale = Math.min(1, this.scale / 0.85); this.calm = 0; this.resize(); } }
  }

  /** A picture of what is on the screen now. */
  shot(width?: number, draw = () => this.composer.render(0)): Promise<Blob | null> {
    draw();
    if (!width) return new Promise((done) => this.canvas.toBlob(done, 'image/png'));
    const c = document.createElement('canvas'), k = this.canvas.width / this.canvas.height;
    c.width = width; c.height = Math.round((width * 10) / 16);
    const wide = Math.min(this.canvas.width, this.canvas.height * 1.6), tall = wide / 1.6;
    void k;
    c.getContext('2d')!.drawImage(this.canvas, (this.canvas.width - wide) / 2, (this.canvas.height - tall) / 2, wide, tall, 0, 0, c.width, c.height);
    return new Promise((done) => c.toBlob(done, 'image/jpeg', 0.82));
  }
}
