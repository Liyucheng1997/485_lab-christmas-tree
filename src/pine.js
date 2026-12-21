import * as THREE from "three";
import { lerp, smoothstep } from "./util.js";

/** 一棵高度为 1 的雪松：一层层下垂的枝裙，边缘参差，枝头压着雪。远处的林子和村里的小树都用它。 */
export function makePineGeometry(rand, { tiers = 9, snow = 0.75, segs = 15 } = {}) {
  const pos = [], col = [], idx = [];
  const push = (x, y, z, c) => { pos.push(x, y, z); col.push(c[0], c[1], c[2]); return pos.length / 3 - 1; };
  const dark = [0.012, 0.035, 0.03], green = [0.03, 0.085, 0.06], white = [0.62, 0.7, 0.86];
  const mix = (a, b, t) => a.map((v, i) => lerp(v, b[i], t));

  // 树干
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    push(Math.cos(a) * 0.026, -0.05, Math.sin(a) * 0.026, [0.06, 0.04, 0.03]);
    push(Math.cos(a) * 0.02, 0.2, Math.sin(a) * 0.02, [0.06, 0.04, 0.03]);
  }
  for (let k = 0; k < 6; k++) { const a = k * 2, b = ((k + 1) % 6) * 2; idx.push(a, a + 1, b, b, a + 1, b + 1); }

  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const y0 = lerp(0.12, 0.9, Math.pow(t, 0.92));
    const R = lerp(0.27, 0.035, Math.pow(t, 0.85)) * (0.9 + rand() * 0.2);
    const hh = lerp(0.17, 0.11, t), off = rand() * 6.28, lean = (rand() - 0.5) * 0.012;
    const apex = push(lean, y0 + hh, lean, mix(dark, green, 0.5));
    const mid = [], rim = [];
    for (let k = 0; k < segs; k++) {
      const a = off + (k / segs) * Math.PI * 2, tip = k % 2 === 0;
      const j = 0.85 + rand() * 0.3;
      const rm = R * 0.55 * (0.9 + rand() * 0.2), rr = R * (tip ? 1.08 : 0.66) * j;
      const load = smoothstep(0.15, 0.8, rand() * snow + 0.18);
      mid.push(push(Math.cos(a) * rm, y0 + hh * 0.42, Math.sin(a) * rm, mix(green, white, load * 0.85)));
      rim.push(push(Math.cos(a) * rr, y0 - (tip ? 0.028 : 0.004) * (1 - t * 0.5), Math.sin(a) * rr, mix(green, white, load * (tip ? 0.55 : 0.12))));
    }
    const core = push(0, y0 + hh * 0.2, 0, dark);
    for (let k = 0; k < segs; k++) {
      const n = (k + 1) % segs;
      idx.push(apex, mid[n], mid[k], mid[k], mid[n], rim[k], mid[n], rim[n], rim[k]);
      idx.push(core, rim[k], rim[n]); // 底面：抬头看是暗的
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
