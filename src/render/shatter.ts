import * as THREE from 'three';
import { onSphere, random, type V3 } from '../sim/vec';
import { ball, CHUNKS, chunkLook } from './planet';

/** A world in wedges: the outside keeps the map, the walls run to the middle. Every wedge moves as a function of time, so it also runs backwards. */
export class Wreck {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private heat = 1.25;
  private parts: { middle: THREE.Vector3; push: THREE.Vector3; axis: THREE.Vector3; turn: number; stop: number }[] = [];
  static readonly LIFE = 46;

  constructor(look: THREE.ShaderMaterial, readonly born: number, readonly origin: V3, readonly drift: V3, readonly radius: number, dir: V3, force: number, seed: number, readonly maps: THREE.WebGLRenderTarget, cut?: V3) {
    const rnd = random(seed), seeds = Array.from({ length: CHUNKS }, () => onSphere(rnd));
    const src = ball(42), p = src.getAttribute('position'), index = src.index!, pos: number[] = [], chunk: number[] = [], deep: number[] = [];
    const cell = (x: number, y: number, z: number) => {
      const l = Math.hypot(x, y, z);
      let best = 0, near = -2;
      seeds.forEach((s, i) => { const d = (s[0] * x + s[1] * y + s[2] * z) / l + Math.sin(x * 31 + y * 17) * 0.012; if (d > near) [near, best] = [d, i]; });
      return best;
    };
    const at = (i: number): V3 => [p.getX(i), p.getY(i), p.getZ(i)];
    const edges = new Map<number, Map<number, { a: V3; b: V3; c: number }>>();
    const key = (v: V3) => Math.round((v[0] + 1) * 9999) * 4e8 + Math.round((v[1] + 1) * 9999) * 2e4 + Math.round((v[2] + 1) * 9999);
    const add = (v: V3, c: number, d: number) => { pos.push(...v); chunk.push(c); deep.push(d); };
    for (let i = 0; i < index.count; i += 3) {
      const t = [at(index.getX(i)), at(index.getX(i + 1)), at(index.getX(i + 2))], c = cell(t[0][0] + t[1][0] + t[2][0], t[0][1] + t[1][1] + t[2][1], t[0][2] + t[1][2] + t[2][2]);
      for (const v of t) add(v, c, 0);
      // The bottom of the wedge.
      for (const v of t) add(v, c, 1);
      for (let k = 0; k < 3; k++) {
        const a = t[k], b = t[(k + 1) % 3], ka = key(a), kb = key(b), twin = edges.get(kb)?.get(ka);
        if (!twin) { let from = edges.get(ka); if (!from) edges.set(ka, from = new Map()); from.set(kb, { a, b, c }); continue; }
        if (twin.c === c) continue;
        const rows = 4;
        for (const own of [c, twin.c]) for (let r = 0; r < rows; r++) {
          const d0 = r / rows, d1 = (r + 1) / rows;
          add(a, own, d0); add(b, own, d0); add(b, own, d1); add(a, own, d0); add(b, own, d1); add(a, own, d1);
        }
      }
    }
    src.dispose();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('chunk', new THREE.Float32BufferAttribute(chunk, 1));
    g.setAttribute('deep', new THREE.Float32BufferAttribute(deep, 1));
    const m = chunkLook(look);
    m.uniforms.mapA.value = maps.textures[0]; m.uniforms.mapB.value = maps.textures[1];
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.scale.setScalar(radius);
    const hit = new THREE.Vector3(...dir);
    if (cut) {
      this.heat = 0.62;
      // Two halves that lean away from each other: every wedge moves as its half does.
      const n = new THREE.Vector3(...cut), hinge = new THREE.Vector3(...hit.toArray()).cross(n).normalize();
      for (const s of seeds) {
        const side = Math.sign(n.dot(new THREE.Vector3(...s))) || 1;
        this.parts.push({ middle: new THREE.Vector3(), push: n.clone().multiplyScalar(side * 0.075), axis: hinge, turn: side * 0.035, stop: 34 + rnd() * 6 });
      }
      return;
    }
    for (const s of seeds) {
      const middle = new THREE.Vector3(...s).multiplyScalar(0.72), facing = Math.max(0, middle.clone().normalize().dot(hit)), speed = (0.05 + rnd() * 0.12 + facing * 0.17) * (0.55 + force * 0.75);
      this.parts.push({ middle, push: middle.clone().normalize().addScaledVector(new THREE.Vector3(...onSphere(rnd)), 0.35).multiplyScalar(speed), axis: new THREE.Vector3(...onSphere(rnd)), turn: (rnd() - 0.5) * (0.5 + force * 0.5), stop: 24 + rnd() * 20 });
    }
  }

  /** False once every piece is gone. */
  update(time: number): boolean {
    const t = time - this.born, q = new THREE.Quaternion(), v = new THREE.Vector3(), u = this.mesh.material.uniforms;
    this.mesh.visible = t >= 0 && t < Wreck.LIFE;
    if (!this.mesh.visible) return t < Wreck.LIFE + 60;
    this.parts.forEach((p, i) => {
      // A held breath first, then it flies apart.
      const go = t < 0.7 ? t * t * 0.35 : t - 0.53, s = Math.max(0, 1 - Math.max(0, t - p.stop) / 8);
      q.setFromAxisAngle(p.axis, p.turn * go);
      v.copy(p.middle).applyQuaternion(q).negate().add(p.middle).addScaledVector(p.push, go);
      v.addScaledVector(p.middle, 0.03 * Math.min(1, t * 2));
      (u.cPos.value as THREE.Vector4[])[i].set(v.x, v.y, v.z, s);
      (u.cRot.value as THREE.Vector4[])[i].set(q.x, q.y, q.z, q.w);
    });
    u.hit.value = Math.max(0.06, this.heat * Math.exp(-t / 13));
    return true;
  }

  dispose(): void { this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.maps.dispose(); }
}
