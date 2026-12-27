import * as THREE from 'three';
import { defines, NOISE, shared, uniforms } from './glsl';
import { LIGHT, lightUniforms } from './planet';

const LOCAL = /* glsl */ `out vec3 vP; uniform float at; void main() { vP = position * at; gl_Position = projectionMatrix * modelViewMatrix * vec4(vP, 1.); }`;
const base = () => ({ glslVersion: THREE.GLSL3, defines: defines(), vertexShader: LOCAL });

export function gasLook(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    ...base(),
    uniforms: { ...uniforms(), ...lightUniforms(), at: { value: 1 }, tint: { value: new THREE.Vector3() }, seed: { value: 0 }, photo: { value: null }, real: { value: 0 }, scars: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) }, heat: { value: 0 } },
    fragmentShader: /* glsl */ `
in vec3 vP; out vec4 color;
uniform vec3 eye, tint;
uniform float seed, heat, real;
uniform sampler2D photo;
uniform vec4 scars[8]; // where, and how fresh times how large
${NOISE}${LIGHT}
vec3 shifted(vec3 c, float by) { float co = cos(by), si = sin(by); vec3 k = vec3(.57735); return max(c * co + cross(k, c) * si + k * dot(k, c) * (1. - co), 0.); }
void main() {
  vec3 p = normalize(vP), look = normalize(vP - eye);
  float view = max(0., dot(p, -look));
  // Winds that run past each other. Where they meet they curl.
  float lane = p.y * 8., a = time * sin(lane * 1.9 + 1.) * .03, c = cos(a), s = sin(a);
  vec3 q = vec3(p.x * c - p.z * s, p.y, p.x * s + p.z * c) + seed;
  vec3 bend = vec3(cloud(q * vec3(3., 8., 3.)), cloud(q * vec3(3., 8., 3.) + 20.), cloud(q * vec3(3., 8., 3.) + 40.)) - .47;
  vec3 curl = vec3(cloud(q * vec3(8., 22., 8.) + bend * 5.), cloud(q * vec3(8., 22., 8.) + bend * 5. + 30.), 0.) - .47;
  float dark = 0., glare = 0.;
  for (int i = 0; i < 8; i++) {
    if (scars[i].w <= 0.) continue;
    float d = acos(clamp(dot(p, normalize(scars[i].xyz)), -1., 1.)) / (.05 + .16 * min(1.6, length(scars[i].xyz)));
    float edge = d * (1. + bend.x * 1.2 + curl.x * .8);
    dark = max(dark, (smoothstep(1., .3, edge) + .6 * exp(-pow((edge - 1.5) / .2, 2.))) * min(1., scars[i].w * 1.4));
    glare += smoothstep(1.1, 0., edge) * smoothstep(.93, 1., scars[i].w);
  }
  float flow = p.y + bend.y * .13 + curl.y * .055, streak = cloud(q * vec3(5., 60., 5.) + bend * 7. + curl * 5.);
  vec3 eyeOf = normalize(vec3(.62, -.3, .74)), w = vec3(p.x * c - p.z * s, p.y, p.x * s + p.z * c);
  vec2 st = vec2(dot(w - eyeOf, normalize(vec3(-eyeOf.z, 0., eyeOf.x))), (w.y - eyeOf.y) * 1.7);
  float storm = length(st) + curl.x * .03, in_ = smoothstep(.26, .17, storm) * step(0., dot(w, eyeOf));
  float spiral = sin(storm * 74. - atan(st.y, st.x) * 2. + time * .3 + curl.y * 9.);
  float band = sin(flow * 21. + seed) * .5 + sin(flow * 47. + 1.7) * .3 + sin(flow * 9. + .6) * .35;
  vec3 cream = mix(vec3(1., .88, .7), tint, .3), rust = mix(shifted(tint, -.6), vec3(.6, .24, .12), .45), cool = mix(shifted(tint, .8), vec3(.3, .45, .7), .35);
  vec3 k = mix(tint * .55, cream, smoothstep(-.2, .7, band));
  k = mix(k, rust * .8, smoothstep(.1, -.7, band) * .85);
  k = mix(k, cool * .75, smoothstep(.55, .95, abs(p.y) + bend.x * .3) * .8);
  k *= .72 + .62 * streak;
  k = mix(k, mix(vec3(.95, .36, .16), shifted(tint, -.5), .3) * (.7 + .3 * spiral) + cream * smoothstep(.05, .0, storm) * .4, in_ * .92);
  if (real > .5) {
    // The bands of the photograph, stirred a little so that they move.
    vec3 at = normalize(p + bend * vec3(.035, .012, .035) + curl.xyx * vec3(.022, .009, .022) + vec3(0., .0, sin(time * .05 + p.y * 40.) * .002));
    k = sqrt(textureLod(photo, globe(at), clamp(log2(length(vP - eye) * pixel / max(.12, view) * 326.), 0., 7.)).rgb) * mix(vec3(1.), tint / max(tint.r, max(tint.g, tint.b)), .25) * (.86 + .28 * streak);
  }
  k = mix(k, vec3(.06, .035, .03), dark * .85);
  vec3 out_ = vec3(0.);
  k *= k * 1.15;
  for (int i = 0; i < 2; i++) {
    if (dot(glow[i], glow[i]) < 1e-5) continue;
    float d = dot(p, sun[i]), day = smoothstep(-.12, .3, d) * max(.05, .25 + d) * open_(p * 1.002, sun[i]);
    out_ += (k * day * 1.35 * (.35 + .65 * pow(view, .55)) + mix(tint, vec3(1., .8, .6), .5) * pow(1. - view, 3.5) * smoothstep(-.2, .4, d) * .4) * glow[i];
  }
  out_ += k * .008 + glowing(glare * 1.7) * min(1., glare) + glowing(heat * (.4 + streak)) * smoothstep(.1, .4, heat);
  color = vec4(out_, 1.);
}` });
}

const FIRE = /* glsl */ `
uniform vec3 eye, tint;
uniform float fury;
vec3 fire(float heat) {
  vec3 c = mix(tint * tint * vec3(.2, .06, .03), tint * vec3(1.25, .42, .12), smoothstep(.08, .42, heat));
  c = mix(c, tint * vec3(1.5, .85, .4), smoothstep(.4, .72, heat));
  return mix(c, mix(vec3(2., 1.75, 1.4), tint * 2.2, .5), smoothstep(.7, 1.05, heat));
}`;

export function starLook(): { face: THREE.ShaderMaterial; flames: THREE.ShaderMaterial } {
  const u = { ...uniforms(), eye: { value: new THREE.Vector3() }, tint: { value: new THREE.Vector3() }, fury: { value: 0 } };
  return {
    face: new THREE.ShaderMaterial({ ...base(), uniforms: { ...u, at: { value: 1 } }, fragmentShader: /* glsl */ `
in vec3 vP; out vec4 color;
${NOISE}${FIRE}
void main() {
  vec3 p = normalize(vP), d = normalize(vP - eye);
  float view = max(0., dot(p, -d));
  vec3 bend = vec3(cloud(p * 3.4 + time * .04), cloud(p * 3.4 + 20. - time * .03), cloud(p * 3.4 + 40.)) - .47;
  float big = cloud(p * 4.2 + bend * 3.2 + time * .02), thread = ridges(p * 9. + bend * 5. - time * .05), cells = noise(p * 58. + bend * 11. + time * .4), tiny = noise(p * 150. - time * .7);
  float heat = big * .62 + thread * .42 + cells * .16 + tiny * .08 - .1 + fury * .35;
  heat -= smoothstep(.36, .27, cloud(p * 2.7 + 40.)) * (.42 + .1 * cells);
  vec3 c = fire(clamp(heat * 1.12, 0., 1.15)) * (.55 + .45 * pow(view, .4)) + tint * vec3(1., .6, .3) * pow(1. - view, 2.4) * 1.1;
  color = vec4(c * (1.1 + fury), 1.);
}` }),
    flames: new THREE.ShaderMaterial({ ...base(), uniforms: { ...u, at: { value: 3.4 } }, side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fragmentShader: /* glsl */ `
in vec3 vP; out vec4 color;
${NOISE}${FIRE}
void main() {
  vec3 d = normalize(vP - eye), m = eye + d * max(0., -dot(eye, d)), side = normalize(m);
  float up = length(m) - 1.;
  float tongue = cloud(side * 5.5 + vec3(0., 0., time * .07)), lick = cloud(side * 17. + vec3(up * 9. - time * .5, 0., 0.) + tongue * 3.);
  float reach = .03 + (.42 + fury) * pow(max(0., tongue - .34) * 1.9, 2.2), flame = smoothstep(reach, reach * .1, up) * smoothstep(.25, .75, lick);
  vec3 c = fire(.35 + .5 * flame) * flame * .9;
  float rays = .6 + .8 * noise(side * 9. + time * .05) * noise(side * 23. - time * .08);
  c += tint * vec3(1., .62, .36) * (exp(-max(0., up) * 8.) * .5 + exp(-max(0., up) * 2.4) * .13 * rays) * smoothstep(2.2, .3, up) * (1. + fury * 2.);
  color = vec4(c, 1.);
}` }),
  };
}

/** Light that passes a black hole is bent, so the sky and the disc behind it show around it. */
export function holeLook(steps: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    ...base(), side: THREE.BackSide, transparent: true, depthWrite: false, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { ...uniforms(), sky: shared.sky, eye: { value: new THREE.Vector3() }, at: { value: 7 }, fed: { value: 0 }, turn: { value: new THREE.Matrix3() } },
    fragmentShader: /* glsl */ `
in vec3 vP; out vec4 color;
uniform vec3 eye; uniform float fed; uniform samplerCube sky; uniform mat3 turn;
${NOISE}
void main() {
  vec3 v = normalize(vP - eye), p = eye;
  vec2 field = meets(p, v, 7.);
  if (field.y < 0.) discard;
  p += v * max(0., field.x);
  vec3 around = cross(p, v), light = vec3(0.);
  float h2 = dot(around, around), cover = 0., far = length(p), jitter = grain(vec3(gl_FragCoord.xy, 1.));
  p += v * jitter * .12;
  bool lost = false;
  for (int i = 0; i < ${steps}; i++) {
    float go = clamp((far - .85) * .19, .025, .5);
    vec3 was = p;
    v += -1.5 * h2 * p / pow(far, 5.) * go; p += v * go; far = length(p);
    if (was.y * p.y < 0.) {
      vec3 at = mix(was, p, was.y / (was.y - p.y));
      float r = length(at.xz);
      if (r > 1.5 && r < 5.4) {
        float a = atan(at.z, at.x), swirl = a + time * 1.9 / pow(r, 1.5) + 5.5 / r;
        float streak = cloud(vec3(cos(swirl) * r * .7, sin(swirl) * r * .7, r * 3.4)) * 1.15 + noise(vec3(r * 15., cos(swirl) * 2., sin(swirl) * 2.)) * .35;
        float dense = smoothstep(1.5, 1.9, r) * smoothstep(5.4, 2.6, r) * smoothstep(.28, .85, streak);
        float toward = dot(normalize(vec3(at.z, 0., -at.x)), -normalize(v)), boost = pow(1. + .55 * toward / sqrt(r), 3.);
        vec3 heat = mix(vec3(3.4, 2.7, 2.), vec3(2.4, .95, .22), smoothstep(1.55, 2.5, r));
        heat = mix(heat, vec3(1.1, .2, .05), smoothstep(2.3, 4.6, r));
        light += heat * dense * boost * (.24 + fed * .7) * (1. - cover);
        cover += dense * .55 * (1. - cover);
      }
    }
    if (far < 1.) { lost = true; break; }
    if (far > 7.2 && dot(p, v) > 0.) break;
  }
  float pass_ = sqrt(h2);
  light += vec3(1.6, .95, .5) * exp(-abs(pass_ - 2.62) * 15.) * .16 * (1. - cover);
  // The bent sky replaces the straight one, softly towards the rim.
  float bent = lost ? 1. : smoothstep(6.9, 5., pass_);
  if (!lost) light += texture(sky, turn * normalize(v)).rgb * bent * (1. - cover);
  color = vec4(light, max(cover, bent));
}` });
}

export function ringLook(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    ...base(), side: THREE.DoubleSide, transparent: true, depthWrite: false,
    uniforms: { ...uniforms(), ...lightUniforms(), at: { value: 1 }, tint: { value: new THREE.Vector3(0.8, 0.7, 0.6) } },
    fragmentShader: /* glsl */ `
in vec3 vP; out vec4 color;
uniform vec3 eye, tint;
${NOISE}${LIGHT}
void main() {
  float far = length(vP.xz), reach = length(vP - eye) * pixel, k = ringDense(far) * ring;
  if (k < .004) discard;
  // Up close the ring is made of pieces.
  float grit = pow(noise(vP * 330.), 2.);
  k *= mix(1., .35 + 1.6 * grit, clamp(1. - reach * 500., 0., 1.));
  vec3 d = normalize(vP - eye), tone = mix(tint, vec3(.78, .8, .86), noise(vec3(far * 43., 9., 0.)) * .55), c = vec3(0.);
  for (int i = 0; i < 2; i++) {
    if (dot(glow[i], glow[i]) < 1e-5) continue;
    vec2 dark = meets(vP, sun[i], 1.);
    float lit = dark.y > 0. ? smoothstep(.0, .12, length(vP + sun[i] * max(0., -dot(vP, sun[i]))) - .97) : 1.;
    c += tone * (.3 + .75 * k) * mix(.03, 1., lit) * (.6 + .6 * pow(max(0., dot(d, sun[i])), 3.)) * glow[i];
  }
  color = vec4(c, min(1., k * .95));
}` });
}

const STARS = /* glsl */ `
vec3 heaven(vec3 d) {
  vec3 c = vec3(0.), pole = normalize(vec3(.35, .82, .3));
  float band = dot(d, pole), glow_ = exp(-band * band * 11.), dust = cloud(d * 5. + 3.), fine = cloud(d * 13. + 7.);
  c += mix(vec3(.02, .024, .04), vec3(.075, .058, .05), smoothstep(.3, .7, dust)) * glow_ * (.35 + 1.1 * fine) * .55;
  c *= 1. - .85 * smoothstep(.46, .64, cloud(d * 7. + 31.)) * exp(-band * band * 42.);
  c += vec3(.02, .006, .012) * pow(cloud(d * 2.6 + 60.), 3.) * 1.6;
  for (int k = 0; k < 3; k++) {
    float size = k == 0 ? 42. : k == 1 ? 95. : 190.;
    vec3 p = d * size, i = floor(p);
    float r = grain(i + float(k) * 17.);
    float rare = k == 2 ? .955 - glow_ * .17 : .965 - glow_ * .03;
    if (r < rare) continue;
    vec3 at = i + .3 + .4 * vec3(grain(i + 3.1), grain(i + 5.7), grain(i + 9.3));
    float off = length(cross(at, d)) / size, bright = pow(grain(i + 1.7), 6.) * 3. + .12, w = k == 0 ? .0011 : k == 1 ? .0008 : .00062;
    vec3 tone = mix(vec3(1., .72, .5), vec3(.68, .8, 1.), grain(i + 12.));
    c += mix(tone, vec3(1.), .35) * bright * smoothstep(w, w * .2, off) * (k == 0 ? 1.5 : 1.);
  }
  return c;
}`;

export function skyLook(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, defines: defines(), side: THREE.BackSide, depthWrite: false, depthTest: false, uniforms: uniforms(),
    vertexShader: /* glsl */ `out vec3 vP; void main() { vP = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.); gl_Position = p.xyww; }`,
    fragmentShader: /* glsl */ `in vec3 vP; out vec4 color; ${NOISE}${STARS} void main() { color = vec4(heaven(normalize(vP)), 1.); }` });
}
