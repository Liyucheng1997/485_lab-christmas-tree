import * as THREE from "three";
import { mulberry32, clamp, GLOBE_R, GLOBE_C, LITE } from "./util.js";
import { groundHeight } from "./stage.js";

/* 摇一摇扬起来的雪和金粉：每一片都有自己的速度，被漩涡卷着上升、打转，再慢慢落回地面。
 * 顺带管一小池火花（敲彩球、星星落定时用）。 */

const N = LITE ? 1800 : 4200, SPARKS = 700;

export function createFlurry(stage) {
  const rand = mulberry32(64);
  const group = new THREE.Group();
  const pos = new Float32Array(N * 3), vel = new Float32Array(N * 3), look = new Float32Array(N * 2);
  const seed = Float32Array.from({ length: N * 3 }, rand);
  let energy = 0, alive = false, dir = 1;

  const mk = (count, p, l, additive) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    g.setAttribute("aLook", new THREE.BufferAttribute(l, 2)); // 透明度，色调（0 雪 / 1 金）
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uScale: { value: 1 }, uSize: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute vec2 aLook; uniform float uScale, uSize; varying vec2 vL;
        void main() {
          vL = aLook;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp((${additive ? "0.07" : "mix(0.055, 0.045, aLook.y)"}) * uSize * uScale / -mv.z, 1.3, 40.0);
          gl_Position = aLook.x < 0.01 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
        }`,
      fragmentShader: additive
        ? "varying vec2 vL; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(mix(vec3(1.0, 0.62, 0.22), vec3(1.0, 0.92, 0.7), vL.y) * 2.2 * exp(-d * d * 6.0) * vL.x, 1.0); }"
        : "varying vec2 vL; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; float a = (1.0 - smoothstep(0.3, 1.0, d)) * vL.x; if (a < 0.01) discard; gl_FragColor = vec4(mix(vec3(0.86, 0.91, 1.0), vec3(1.7, 1.15, 0.45), vL.y), a); }",
    });
    const pts = new THREE.Points(g, m);
    pts.frustumCulled = false; pts.renderOrder = 9;
    group.add(pts);
    return pts;
  };
  const flakes = mk(N, pos, look, false);

  const sp = new Float32Array(SPARKS * 3), sv = new Float32Array(SPARKS * 3), sl = new Float32Array(SPARKS * 2), life = new Float32Array(SPARKS), span = new Float32Array(SPARKS).fill(1);
  const sparks = mk(SPARKS, sp, sl, true);
  let head = 0, sparkLive = 0;

  const setScale = (w, h, pr) => { const v = (h * pr * 0.5) / Math.tan((stage.camera.fov * Math.PI) / 360); flakes.material.uniforms.uScale.value = sparks.material.uniforms.uScale.value = v; };
  stage.onResize(setScale);
  setScale(window.innerWidth, window.innerHeight, stage.pixelRatio);

  const RMAX = GLOBE_R - 0.18;
  function shake(strength = 1) {
    dir = -dir;
    for (let i = 0; i < N; i++) {
      const o = i * 3;
      if (look[i * 2] < 0.05) {
        // 从雪地里扬起来
        const a = seed[o] * 6.283 + rand() * 6.283, r = Math.sqrt(rand()) * 5.7;
        pos[o] = Math.sin(a) * r; pos[o + 2] = Math.cos(a) * r;
        pos[o + 1] = groundHeight(pos[o], pos[o + 2]) + 0.05;
      }
      look[i * 2] = 0.95;
      look[i * 2 + 1] = seed[o + 1] > 0.86 ? 1 : 0;
      vel[o] += (rand() - 0.5) * 6 * strength;
      vel[o + 1] += (1.5 + rand() * 6.5) * strength;
      vel[o + 2] += (rand() - 0.5) * 6 * strength;
    }
    energy = Math.min(1.6, energy + strength);
    alive = true;
  }

  /** 在 (x,y,z) 炸开一小把金色火花。 */
  function burst(x, y, z, n = 26, speed = 1, size = 1) {
    for (let k = 0; k < n; k++) {
      const i = head; head = (head + 1) % SPARKS;
      const o = i * 3, u = rand() * 2 - 1, a = rand() * 6.283, r = Math.sqrt(1 - u * u), v = speed * (0.35 + rand() * 0.9);
      sp.set([x, y, z], o);
      sv.set([Math.cos(a) * r * v, u * v + 0.35 * speed, Math.sin(a) * r * v], o);
      life[i] = 1; span[i] = (0.7 + rand() * 0.9) * size; sl[i * 2 + 1] = rand();
    }
    sparkLive = 2.6;
  }

  function update(t, dt) {
    if (sparkLive > 0) {
      sparkLive -= dt;
      const drag = Math.exp(-dt * 1.9);
      for (let i = 0; i < SPARKS; i++) {
        if (life[i] <= 0) { sl[i * 2] = 0; continue; }
        const o = i * 3;
        life[i] -= dt / span[i];
        sv[o] *= drag; sv[o + 1] = sv[o + 1] * drag - dt * 0.75; sv[o + 2] *= drag;
        sp[o] += sv[o] * dt; sp[o + 1] += sv[o + 1] * dt; sp[o + 2] += sv[o + 2] * dt;
        const L = Math.max(0, life[i]);
        sl[i * 2] = L * (0.7 + 0.3 * Math.sin(t * 30 + i * 1.7));
      }
      sparks.geometry.attributes.position.needsUpdate = sparks.geometry.attributes.aLook.needsUpdate = true;
    }
    sparks.visible = sparkLive > 0;
    flakes.visible = alive;
    if (!alive) return;

    energy *= Math.exp(-dt * 0.42);
    let any = false;
    const k = 1 - Math.exp(-dt * 1.7);
    for (let i = 0; i < N; i++) {
      const li = i * 2;
      if (look[li] < 0.01) continue;
      any = true;
      const o = i * 3;
      let x = pos[o], y = pos[o + 1], z = pos[o + 2];
      const r = Math.hypot(x, z) + 0.001, s1 = seed[o], s2 = seed[o + 1], s3 = seed[o + 2];
      // 目标速度：绕轴的漩涡 + 乱流 + 自己的下落
      const w = dir * energy * (2.6 - r * 0.24);
      const n1 = Math.sin(y * 1.3 + t * 1.1 + s1 * 6.3), n2 = Math.sin(x * 1.1 - t * 0.9 + s2 * 6.3), n3 = Math.cos(z * 1.2 + t * 0.8 + s3 * 6.3);
      const tx = (z / r) * w * Math.min(r, 2.5) * 0.8 + n1 * (0.12 + energy * 0.9);
      const tz = (-x / r) * w * Math.min(r, 2.5) * 0.8 + n3 * (0.12 + energy * 0.9);
      const ty = -(0.34 + s1 * 0.42) + energy * (1.15 * n2 + 0.75 - y * 0.12);
      vel[o] += (tx - vel[o]) * k; vel[o + 1] += (ty - vel[o + 1]) * k; vel[o + 2] += (tz - vel[o + 2]) * k;
      x += vel[o] * dt; y += vel[o + 1] * dt; z += vel[o + 2] * dt;
      // 撞到玻璃就贴着滑
      const dy = y - GLOBE_C.y, d = Math.hypot(x, dy, z);
      if (d > RMAX) {
        const f = RMAX / d; x *= f; z *= f; y = GLOBE_C.y + dy * f;
        const nx = x / RMAX, ny = (dy * f) / RMAX, nz = z / RMAX, vn = vel[o] * nx + vel[o + 1] * ny + vel[o + 2] * nz;
        if (vn > 0) { vel[o] -= nx * vn * 1.3; vel[o + 1] -= ny * vn * 1.3; vel[o + 2] -= nz * vn * 1.3; }
      }
      // 落地：停住，慢慢化进雪里
      if (y < 0.1) {
        const gy = groundHeight(x, z) + 0.015;
        if (y < gy) {
          y = gy;
          if (energy < 0.35) { vel[o] = vel[o + 1] = vel[o + 2] = 0; look[li] = Math.max(0, look[li] - dt * 0.8); }
          else vel[o + 1] = Math.abs(vel[o + 1]) * 0.5 + energy * 2 * s3;
        }
      }
      pos[o] = x; pos[o + 1] = y; pos[o + 2] = z;
    }
    if (!any) alive = false;
    flakes.geometry.attributes.position.needsUpdate = flakes.geometry.attributes.aLook.needsUpdate = true;
  }

  return { group, shake, burst, update, get energy() { return clamp(energy, 0, 1.6); } };
}
