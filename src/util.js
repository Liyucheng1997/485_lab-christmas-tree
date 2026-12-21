import * as THREE from "three";

/** 整个世界外面罩着的那层玻璃。站在雪地里时它有 400 那么大（就是夜空），镜头退远后一路缩成桌上的水晶球。
 *  uR 半径 · uC 球心 · uG 退出去多少（0 在雪地里，1 在书桌前） · uOut 镜头是否已经在玻璃外面 */
export const GLOBE_R = 6.4;
export const W = { uR: { value: 400 }, uC: { value: new THREE.Vector3(0, 2.3, 0) }, uG: { value: 0 }, uOut: { value: 0 } };
export const GLOBE_C = new THREE.Vector3(0, 2.3, 0);

export const HOME_ANG = 0.42; // 主视角的方位角：村庄、底座铭牌、书桌都按它来摆
export const LITE = matchMedia("(pointer: coarse)").matches; // 手机、平板：少画一点

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** 可复现的随机数：同一个种子永远长出同一棵树，照片的位置才不会错位。 */
export function mulberry32(seed) {
  let a = seed | 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 二维值噪声 + 分形叠加，雪地起伏用。 */
export function makeNoise2D(seed = 1) {
  const hash = (x, y) => {
    const s = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const noise = (x, y) => {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };
  return (x, y, octaves = 4) => {
    let v = 0, amp = 0.5, f = 1, norm = 0;
    for (let i = 0; i < octaves; i++) {
      v += noise(x * f, y * f) * amp;
      norm += amp;
      amp *= 0.5;
      f *= 2.03;
    }
    return v / norm;
  };
}

/** 径向渐变贴图：光晕一律用它，Sprite 不给贴图会是一块实心方片。 */
export function radialTexture(size, stops) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [at, color] of stops) grad.addColorStop(at, color);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** 带一点过冲的弹出：t 在 0..1。 */
export const backOut = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2));

/** 着色器里共用的二维噪声。 */
export const GLSL_NOISE = /* glsl */ `
  float h21(vec2 p) { p = fract(p * vec2(234.34, 435.345)); p += dot(p, p + 34.23); return fract(p.x * p.y); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) { return vnoise(p) * 0.55 + vnoise(p * 2.07 + 9.1) * 0.28 + vnoise(p * 4.13 + 3.7) * 0.17; }`;
