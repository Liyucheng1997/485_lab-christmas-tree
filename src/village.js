import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { mulberry32, lerp, smoothstep, HOME_ANG } from "./util.js";
import { groundHeight, MAX_POOLS } from "./stage.js";
import { makePineGeometry } from "./pine.js";

/* 树脚下的小村子：木屋、教堂、路灯、雪人、冰湖上的两个人，绕着树跑的小火车，偶尔飞过的雪橇。
 * 每一样都是几何体拼的；同一种材质合并成一个网格，整个村子只占几次绘制。 */

const UP = new THREE.Vector3(0, 1, 0);
const TAU = Math.PI * 2;
const TRACK_R = 2.5, TRACK_Y = 0.05;

/** 按材质归堆的几何体收集器。 */
class Kit {
  constructor() { this.bins = {}; this.stack = [new THREE.Matrix4()]; this.ord = 0; }
  get m() { return this.stack[this.stack.length - 1]; }
  at(x, y, z, ry, fn, scale = 1) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(UP, ry), new THREE.Vector3(scale, scale, scale));
    this.stack.push(this.m.clone().multiply(m));
    fn();
    this.stack.pop();
  }
  add(bin, geo, color, { p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1] } = {}) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const name of Object.keys(g.attributes)) if (name !== "position" && name !== "normal") g.deleteAttribute(name);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), new THREE.Vector3(...s));
    g.applyMatrix4(this.m.clone().multiply(m));
    const n = g.attributes.position.count, c = new THREE.Color(color), col = new Float32Array(n * 3), ord = new Float32Array(n).fill(this.ord);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.setAttribute("aOrd", new THREE.BufferAttribute(ord, 1));
    (this.bins[bin] ||= []).push(g);
  }
  build(mats, { shadow = true } = {}) {
    const group = new THREE.Group();
    for (const [k, list] of Object.entries(this.bins)) {
      const mesh = new THREE.Mesh(mergeGeometries(list), mats[k]);
      if (k !== "glow") { mesh.castShadow = shadow; mesh.receiveShadow = true; }
      group.add(mesh);
    }
    return group;
  }
}

const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (a, b, h, n = 10) => new THREE.CylinderGeometry(a, b, h, n);
const ball = (r, n = 12) => new THREE.SphereGeometry(r, n, Math.max(6, Math.round(n * 0.7)));
const cone = (r, h, n = 10) => new THREE.ConeGeometry(r, h, n);

/** 山墙：三角柱，底边宽 w、高 h、厚 d，立在 y=0 上。 */
function gable(w, h, d) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(0, h); s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }).translate(0, 0, -d / 2);
}
/** 压在屋顶上的厚雪：截面圆鼓鼓的一条。 */
function snowSlab(len, thick, depth) {
  const s = new THREE.Shape();
  s.moveTo(-len / 2, 0);
  s.lineTo(len / 2, 0);
  s.bezierCurveTo(len / 2 + thick * 0.9, thick * 0.1, len / 2 + thick * 0.5, thick, len / 2 - thick * 0.4, thick);
  s.bezierCurveTo(len * 0.1, thick * 1.18, -len * 0.2, thick * 0.92, -len / 2, thick * 0.95);
  s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth: depth - 0.03, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.012, bevelSegments: 2, curveSegments: 8 }).translate(0, 0, -(depth - 0.03) / 2);
}

const SNOW = 0xe9f0fc, WARM = 0xffa646;
const FAIRY = [0xff4a3a, 0xffc33d, 0x4bd67c, 0x57a2ff, 0xff78b8];

function house(kit, rand, { w = 0.92, d = 0.74, h = 0.42, roof = 0.36, wall = 0x5b3322, trim = 0xe8dcc4, door = 0x8c1c1c }) {
  const over = 0.1, slope = Math.atan2(roof, w / 2), len = Math.hypot(w / 2 + over, (roof * (w / 2 + over)) / (w / 2));
  kit.add("matte", box(w + 0.06, 0.12, d + 0.06), 0x3a3a42, { p: [0, 0, 0] });
  kit.add("matte", box(w, h, d), wall, { p: [0, 0.04 + h / 2, 0] });
  for (let i = 1; i < 6; i++) kit.add("matte", box(w + 0.012, 0.008, d + 0.012), new THREE.Color(wall).multiplyScalar(0.55), { p: [0, 0.04 + (h * i) / 6, 0] });
  for (const x of [-1, 1]) for (const z of [-1, 1]) kit.add("matte", box(0.045, h, 0.045), trim, { p: [(x * w) / 2, 0.04 + h / 2, (z * d) / 2] });
  // 屋顶是绕着 z 轴的两坡：山墙朝前（+z）
  const y1 = 0.04 + h;
  kit.add("matte", gable(w, roof, d), wall, { p: [0, y1, 0] });
  for (const sg of [-1, 1]) {
    const cx = (sg * (w / 2 + over)) / 2, cy = y1 + roof - (roof * (w / 2 + over)) / w;
    kit.add("matte", box(len, 0.03, d + 0.2), 0x2e2220, { p: [cx, cy + 0.012, 0], r: [0, 0, -sg * slope] });
    const slab = snowSlab(len * 0.98, 0.075 + rand() * 0.02, d + 0.21);
    if (sg < 0) slab.rotateY(Math.PI);
    kit.add("matte", slab, SNOW, { p: [cx, cy + 0.026, 0], r: [0, 0, -sg * slope] });
    kit.add("matte", box(len, 0.045, 0.02), trim, { p: [cx, cy - 0.012, d / 2 + 0.095], r: [0, 0, -sg * slope] });
  }
  kit.add("matte", cyl(0.055, 0.055, d + 0.2, 8), SNOW, { p: [0, y1 + roof + 0.055, 0], r: [Math.PI / 2, 0, 0] });
  // 烟囱
  const chx = w * 0.27, chz = -d * 0.2, chy = y1 + roof * 0.72;
  kit.add("matte", box(0.12, 0.34, 0.12), 0x6d3b30, { p: [chx, chy, chz] });
  kit.add("matte", box(0.15, 0.05, 0.15), SNOW, { p: [chx, chy + 0.185, chz] });
  // 门、窗
  const win = (x, y, z, ry, ww = 0.14, hh = 0.16) => {
    kit.at(x, y, z, ry, () => {
      kit.add("matte", box(ww + 0.045, hh + 0.045, 0.02), trim, { p: [0, 0, 0.004] });
      kit.add("glow", box(ww, hh, 0.02), WARM, { p: [0, 0, 0.012] });
      kit.add("matte", box(0.012, hh, 0.02), trim, { p: [0, 0, 0.02] });
      kit.add("matte", box(ww, 0.012, 0.02), trim, { p: [0, 0, 0.02] });
      kit.add("matte", box(ww + 0.07, 0.022, 0.045), SNOW, { p: [0, -hh / 2 - 0.022, 0.024] });
    });
  };
  const fz = d / 2 + 0.002;
  kit.add("matte", box(0.17, 0.27, 0.025), door, { p: [0, 0.04 + 0.135, fz] });
  kit.add("matte", new THREE.TorusGeometry(0.042, 0.014, 6, 14), 0x1f5a34, { p: [0, 0.04 + 0.19, fz + 0.022] }); // 门上的花环
  kit.add("matte", ball(0.011, 6), 0xc22424, { p: [0, 0.04 + 0.152, fz + 0.034] });
  kit.add("matte", box(0.3, 0.03, 0.16), SNOW, { p: [0, 0.055, fz + 0.08] });
  win(-w * 0.31, 0.04 + h * 0.55, fz, 0); win(w * 0.31, 0.04 + h * 0.55, fz, 0);
  win(0, y1 + roof * 0.33, fz, 0, 0.11, 0.12);
  for (const sg of [-1, 1]) win((sg * w) / 2 + sg * 0.002, 0.04 + h * 0.55, 0, (sg * Math.PI) / 2, 0.18, 0.16);
  // 檐下的彩灯
  for (const sg of [-1, 1]) for (let i = 0; i < 7; i++) {
    const f = (i + 0.5) / 7, x = sg * (w / 2 + over) * f, y = y1 + roof - (roof * f * (w / 2 + over)) / (w / 2) - 0.045 - Math.sin(((i % 2) + 0.5) * Math.PI) * 0.012;
    kit.add("glow", ball(0.0135, 6), FAIRY[(i + (sg > 0 ? 2 : 0)) % FAIRY.length], { p: [x, y, d / 2 + 0.115] });
  }
  return { chimney: [chx, chy + 0.22, chz] };
}

function church(kit) {
  const w = 0.78, d = 1.15, h = 0.55, roof = 0.5, wall = 0xcfc8ba, y1 = 0.04 + h;
  kit.add("matte", box(w, h, d), wall, { p: [0, 0.04 + h / 2, 0] });
  kit.add("matte", gable(w, roof, d), wall, { p: [0, y1, 0] });
  const over = 0.08, slope = Math.atan2(roof, w / 2), len = Math.hypot(w / 2 + over, (roof * (w / 2 + over)) / (w / 2));
  for (const sg of [-1, 1]) {
    const cx = (sg * (w / 2 + over)) / 2, cy = y1 + roof - (roof * (w / 2 + over)) / w;
    kit.add("matte", box(len, 0.03, d + 0.1), 0x2a2a36, { p: [cx, cy + 0.01, 0], r: [0, 0, -sg * slope] });
    const slab = snowSlab(len * 0.98, 0.07, d + 0.1);
    if (sg < 0) slab.rotateY(Math.PI);
    kit.add("matte", slab, SNOW, { p: [cx, cy + 0.024, 0], r: [0, 0, -sg * slope] });
    for (let i = 0; i < 3; i++) kit.add("glow", box(0.02, 0.26, 0.09), 0xffb45a, { p: [(sg * w) / 2, 0.36, -0.36 + i * 0.32] });
  }
  // 钟楼
  const tz = d / 2 + 0.1;
  kit.add("matte", box(0.36, 1.2, 0.36), wall, { p: [0, 0.6, tz] });
  kit.add("matte", box(0.42, 0.04, 0.42), 0x8f8a80, { p: [0, 1.0, tz] });
  kit.add("matte", box(0.42, 0.05, 0.42), SNOW, { p: [0, 1.22, tz] });
  for (let i = 0; i < 4; i++) kit.at(0, 1.11, tz, (i * Math.PI) / 2, () => kit.add("glow", box(0.13, 0.15, 0.02), 0xffc163, { p: [0, 0, 0.178] }));
  kit.add("matte", cone(0.3, 0.74, 4), 0x2c3040, { p: [0, 1.61, tz], r: [0, Math.PI / 4, 0] });
  kit.add("matte", cone(0.18, 0.44, 4), SNOW, { p: [0, 1.775, tz], r: [0, Math.PI / 4, 0] });
  kit.add("metal", box(0.014, 0.15, 0.014), 0xe7bd5b, { p: [0, 2.05, tz] });
  kit.add("metal", box(0.08, 0.014, 0.014), 0xe7bd5b, { p: [0, 2.07, tz] });
  kit.add("matte", box(0.17, 0.3, 0.02), 0x54301f, { p: [0, 0.19, tz + 0.185] });
  kit.add("glow", new THREE.CircleGeometry(0.075, 16), 0xff9d4a, { p: [0, 0.62, tz + 0.184] });
}

function lamp(kit) {
  kit.add("matte", cyl(0.012, 0.018, 0.5, 8), 0x16181f, { p: [0, 0.25, 0] });
  kit.add("matte", cyl(0.03, 0.035, 0.04, 8), 0x16181f, { p: [0, 0.02, 0] });
  kit.add("glow", ball(0.034, 10), 0xffc27a, { p: [0, 0.535, 0] });
  kit.add("matte", cone(0.056, 0.045, 8), 0x16181f, { p: [0, 0.585, 0] });
  kit.add("matte", ball(0.045, 8), SNOW, { p: [0, 0.6, 0], s: [1, 0.45, 1] });
  kit.add("matte", new THREE.TorusGeometry(0.03, 0.008, 5, 12), 0x1f5a34, { p: [0, 0.44, 0.012] });
}

function snowman(kit) {
  kit.add("matte", ball(0.15, 18), SNOW, { p: [0, 0.12, 0], s: [1, 0.92, 1] });
  kit.add("matte", ball(0.108, 16), SNOW, { p: [0, 0.31, 0] });
  kit.add("matte", ball(0.078, 16), SNOW, { p: [0, 0.465, 0] });
  kit.add("matte", cone(0.014, 0.08, 8), 0xe06a1c, { p: [0, 0.465, 0.105], r: [Math.PI / 2, 0, 0] });
  for (const x of [-1, 1]) {
    kit.add("matte", ball(0.0095, 6), 0x101014, { p: [x * 0.026, 0.49, 0.07] });
    kit.add("matte", cyl(0.006, 0.008, 0.2, 5), 0x3a2618, { p: [x * 0.17, 0.35, 0], r: [0, 0, -x * 1.05] });
  }
  for (let i = 0; i < 3; i++) kit.add("matte", ball(0.0095, 6), 0x101014, { p: [0, 0.27 + i * 0.045, 0.104 - Math.abs(i - 1) * 0.004] });
  kit.add("matte", new THREE.TorusGeometry(0.075, 0.022, 8, 18), 0xb3202a, { p: [0, 0.405, 0], r: [Math.PI / 2, 0, 0] });
  kit.add("matte", box(0.036, 0.13, 0.016), 0xb3202a, { p: [0.05, 0.335, 0.098], r: [-0.15, 0, 0.12] });
  kit.add("matte", cyl(0.085, 0.085, 0.012, 16), 0x15161c, { p: [0, 0.53, 0] });
  kit.add("matte", cyl(0.052, 0.055, 0.1, 16), 0x15161c, { p: [0, 0.58, 0] });
  kit.add("matte", cyl(0.0565, 0.0565, 0.02, 16), 0xb3202a, { p: [0, 0.545, 0] });
}

/** 滑冰的小人：圆圆的，围着围巾。 */
function skater(coat, scarf) {
  const kit = new Kit();
  for (const x of [-1, 1]) kit.add("matte", cyl(0.011, 0.012, 0.07, 6), 0x22242e, { p: [x * 0.016, 0.035, x * 0.02], r: [x * 0.35, 0, 0] });
  kit.add("matte", cone(0.05, 0.13, 12), coat, { p: [0, 0.12, 0] });
  kit.add("matte", ball(0.027, 12), 0xf0c9a8, { p: [0, 0.196, 0] });
  kit.add("matte", new THREE.TorusGeometry(0.022, 0.009, 6, 12), scarf, { p: [0, 0.172, 0], r: [Math.PI / 2, 0, 0] });
  kit.add("matte", box(0.014, 0.05, 0.01), scarf, { p: [0.004, 0.165, -0.04], r: [0.9, 0, 0] });
  kit.add("matte", ball(0.0285, 12), scarf, { p: [0, 0.206, -0.002], s: [1, 0.8, 1] });
  kit.add("matte", ball(0.01, 6), 0xffffff, { p: [0, 0.233, 0] });
  for (const x of [-1, 1]) kit.add("matte", cyl(0.008, 0.009, 0.075, 6), coat, { p: [x * 0.045, 0.15, 0], r: [0, 0, x * 1.1] });
  return kit;
}

function locomotive(kit) {
  const red = 0xa8161f, black = 0x15171d, gold = 0xe7bd5b;
  kit.add("matte", box(0.17, 0.03, 0.42), black, { p: [0, 0.075, 0] });
  kit.add("metal", cyl(0.068, 0.068, 0.25, 20), red, { p: [0, 0.165, 0.07], r: [Math.PI / 2, 0, 0] });
  for (const z of [-0.02, 0.08, 0.17]) kit.add("metal", cyl(0.07, 0.07, 0.012, 20), gold, { p: [0, 0.165, z], r: [Math.PI / 2, 0, 0] });
  kit.add("metal", cyl(0.052, 0.052, 0.02, 18), black, { p: [0, 0.165, 0.2], r: [Math.PI / 2, 0, 0] });
  kit.add("matte", cyl(0.028, 0.02, 0.08, 12), black, { p: [0, 0.26, 0.15] });
  kit.add("metal", cyl(0.032, 0.032, 0.014, 12), gold, { p: [0, 0.3, 0.15] });
  kit.add("metal", ball(0.026, 12), gold, { p: [0, 0.235, 0.05] });
  kit.add("matte", box(0.165, 0.16, 0.13), red, { p: [0, 0.17, -0.125] });
  kit.add("glow", box(0.17, 0.055, 0.075), WARM, { p: [0, 0.205, -0.125] });
  kit.add("matte", box(0.2, 0.018, 0.17), black, { p: [0, 0.262, -0.125] });
  kit.add("matte", box(0.19, 0.022, 0.16), SNOW, { p: [0, 0.279, -0.125] });
  kit.add("glow", ball(0.019, 10), 0xfff0c8, { p: [0, 0.165, 0.218] });
  kit.add("metal", new THREE.CylinderGeometry(0.02, 0.09, 0.06, 4), black, { p: [0, 0.05, 0.215], r: [0, Math.PI / 4, 0], s: [1, 1, 0.6] });
  for (const x of [-1, 1]) {
    for (const [z, r] of [[-0.13, 0.044], [0, 0.044], [0.12, 0.034]]) {
      kit.add("metal", cyl(r, r, 0.016, 16), 0x7e1018, { p: [x * 0.088, r + 0.012, z], r: [0, 0, Math.PI / 2] });
      kit.add("metal", cyl(r * 0.35, r * 0.35, 0.02, 10), gold, { p: [x * 0.09, r + 0.012, z], r: [0, 0, Math.PI / 2] });
    }
    kit.add("metal", box(0.008, 0.012, 0.17), gold, { p: [x * 0.102, 0.05, -0.06] });
  }
}
function wagon(kit, color, load) {
  kit.add("matte", box(0.17, 0.03, 0.3), 0x15171d, { p: [0, 0.075, 0] });
  kit.add("matte", box(0.17, 0.085, 0.28), color, { p: [0, 0.13, 0] });
  kit.add("metal", box(0.176, 0.012, 0.286), 0xe7bd5b, { p: [0, 0.17, 0] });
  for (const x of [-1, 1]) for (const z of [-0.09, 0.09]) kit.add("metal", cyl(0.032, 0.032, 0.014, 14), 0x2b2d36, { p: [x * 0.086, 0.044, z], r: [0, 0, Math.PI / 2] });
  load(kit);
}
const present = (kit, x, z, s, c, r) => {
  kit.add("matte", box(s, s, s), c, { p: [x, 0.175 + s / 2, z], r: [0, 0.3, 0] });
  kit.add("matte", box(s * 1.03, s * 1.03, s * 0.2), r, { p: [x, 0.175 + s / 2, z], r: [0, 0.3, 0] });
  kit.add("matte", box(s * 0.2, s * 1.03, s * 1.03), r, { p: [x, 0.175 + s / 2, z], r: [0, 0.3, 0] });
};

function reindeer(kit, x, z, rudolph) {
  const fur = 0x6a4226;
  kit.at(x, 0, z, 0, () => {
    kit.add("matte", ball(0.045, 10), fur, { p: [0, 0.13, 0], s: [0.75, 0.8, 1.55] });
    kit.add("matte", cyl(0.015, 0.024, 0.08, 7), fur, { p: [0, 0.18, 0.068], r: [0.55, 0, 0] });
    kit.add("matte", ball(0.024, 8), fur, { p: [0, 0.217, 0.098], s: [0.8, 0.8, 1.45] });
    kit.add(rudolph ? "glow" : "matte", ball(rudolph ? 0.011 : 0.006, 7), rudolph ? 0xff2a18 : 0x15100c, { p: [0, 0.212, 0.134] });
    kit.add("matte", ball(0.012, 6), 0xf3ece0, { p: [0, 0.15, -0.07] });
    for (const sx of [-1, 1]) {
      kit.add("matte", cyl(0.0035, 0.0045, 0.08, 5), 0xcbb08a, { p: [sx * 0.022, 0.263, 0.082], r: [-0.35, 0, -sx * 0.5] });
      kit.add("matte", cyl(0.003, 0.0035, 0.042, 5), 0xcbb08a, { p: [sx * 0.032, 0.274, 0.096], r: [0.8, 0, -sx * 0.4] });
      kit.add("matte", cyl(0.006, 0.0085, 0.11, 5), fur, { p: [sx * 0.022, 0.07, 0.062], r: [-0.75, 0, 0] });
      kit.add("matte", cyl(0.006, 0.0085, 0.11, 5), fur, { p: [sx * 0.022, 0.07, -0.062], r: [0.75, 0, 0] });
    }
    kit.add("matte", new THREE.TorusGeometry(0.036, 0.0045, 5, 14), 0xb3202a, { p: [0, 0.145, 0.045], r: [0.3, 0, 0] });
  });
}
function sleighKit() {
  const kit = new Kit(), red = 0xb0141e, gold = 0xe7bd5b;
  kit.add("matte", box(0.16, 0.07, 0.26), red, { p: [0, 0.1, 0] });
  kit.add("matte", box(0.16, 0.13, 0.03), red, { p: [0, 0.17, -0.13], r: [-0.25, 0, 0] });
  kit.add("matte", box(0.16, 0.09, 0.03), red, { p: [0, 0.14, 0.14], r: [0.4, 0, 0] });
  for (const x of [-1, 1]) {
    kit.add("metal", box(0.01, 0.01, 0.36), gold, { p: [x * 0.07, 0.03, 0.01] });
    kit.add("metal", new THREE.TorusGeometry(0.035, 0.005, 6, 12, Math.PI), gold, { p: [x * 0.07, 0.065, 0.19], r: [0, Math.PI / 2, Math.PI / 2 + Math.PI] });
    kit.add("metal", box(0.012, 0.012, 0.28), gold, { p: [x * 0.082, 0.14, 0] });
  }
  // 圣诞老人和他的布袋
  kit.add("matte", ball(0.056, 12), 0xc01722, { p: [0, 0.19, 0.03], s: [1, 1.1, 0.9] });
  kit.add("matte", ball(0.031, 10), 0xf0c4a0, { p: [0, 0.272, 0.04] });
  kit.add("matte", ball(0.031, 10), 0xffffff, { p: [0, 0.252, 0.055], s: [1, 0.9, 0.8] });
  kit.add("matte", cone(0.032, 0.075, 10), 0xc01722, { p: [0, 0.318, 0.026], r: [-0.4, 0, 0] });
  kit.add("matte", new THREE.TorusGeometry(0.029, 0.0085, 6, 14), 0xffffff, { p: [0, 0.291, 0.034], r: [Math.PI / 2 - 0.3, 0, 0] });
  kit.add("matte", ball(0.0125, 8), 0xffffff, { p: [0, 0.352, 0.01] });
  kit.add("matte", ball(0.075, 12), 0x5a3a22, { p: [0, 0.2, -0.075], s: [1, 1.05, 0.8] });
  for (let i = 0; i < 3; i++) for (const x of [-1, 1]) reindeer(kit, x * 0.062, 0.42 + i * 0.27, false);
  reindeer(kit, 0, 0.42 + 3 * 0.27, true);
  for (const x of [-1, 1]) kit.add("matte", box(0.004, 0.004, 1.12), 0x7a2020, { p: [x * 0.02, 0.165, 0.68] });
  return kit;
}

export function createVillage(stage) {
  const rand = mulberry32(777);
  const group = new THREE.Group();
  group.name = "village";
  const U = { uLit: { value: 0 }, uTime: { value: 0 }, uUp: { value: 0 } };

  const matte = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 });
  const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.75, envMap: stage.envTex, envMapIntensity: 0.6 });
  // 会亮的东西：每件带一个点亮次序，uLit 从 0 走到 1，村子就一户一户亮起来
  const glow = new THREE.MeshBasicMaterial({ vertexColors: true });
  glow.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float aOrd; varying float vOn; uniform float uLit, uTime;").replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      float on = clamp((uLit * 1.2 - aOrd) * 8.0, 0.0, 1.0);
      float fl = 0.94 + 0.06 * sin(uTime * (2.0 + aOrd * 5.0) + aOrd * 60.0);
      vOn = 0.05 + on * fl * 1.75 + step(0.01, on) * step(on, 0.99) * 0.9 * fract(sin(uTime * 40.0) * 99.0);`
    );
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vOn;").replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= vOn;");
  };
  const mats = { matte, metal, glow };

  // ---------------------------------------------------------------- 摆房子
  const kit = new Kit();
  const pools = [], smokes = [], keepOut = [];
  const spot = (rel, r) => { const a = HOME_ANG + rel; return { a, x: Math.sin(a) * r, z: Math.cos(a) * r }; };
  const place = (rel, r, turn, radius, fn) => {
    const { a, x, z } = spot(rel, r);
    keepOut.push([x, z, radius]);
    const y = groundHeight(x, z);
    kit.at(x, y - 0.03, z, a + Math.PI + turn, () => fn(x, y, z, a + Math.PI + turn));
    return { x, y, z, ry: a + Math.PI + turn };
  };
  const homes = [
    [2.72, 4.75, 0.1, { wall: 0x5b3322, door: 0x8c1c1c }],
    [3.62, 4.6, -0.15, { wall: 0x7a2a22, door: 0x20452f, w: 0.84 }],
    [2.1, 4.35, 0.25, { wall: 0x3c4a5c, door: 0xc99a3c, w: 0.86, h: 0.46 }],
    [4.28, 4.45, -0.3, { wall: 0x6b4a2c, door: 0x243a66 }],
    [1.42, 4.95, 0.35, { wall: 0x7a5a3a, door: 0x8c1c1c, w: 0.8 }],
    [4.96, 4.7, -0.35, { wall: 0x54302a, door: 0x20452f, w: 0.88 }],
  ];
  homes.forEach(([rel, r, turn, opt], i) => {
    const ord = 0.1 + i * 0.13;
    kit.ord = ord;
    place(rel, r, turn, 0.78, (x, y, z, ry) => {
      const { chimney } = house(kit, rand, opt);
      const v = new THREE.Vector3(...chimney).applyAxisAngle(UP, ry);
      smokes.push([x + v.x, y + v.y, z + v.z]);
      pools.push([x + Math.sin(ry) * 0.72, z + Math.cos(ry) * 0.72, 0.5, ord]);
    });
  });
  kit.ord = 0.92;
  place(3.17, 5.12, 0, 0.95, (x, y, z, ry) => { church(kit); pools.push([x + Math.sin(ry) * 1.15, z + Math.cos(ry) * 1.15, 0.6, 0.92]); });
  [[-0.98, 3.25], [0.98, 3.2], [2.45, 3.2], [3.85, 3.2], [-0.42, 5.0]].forEach(([rel, r], i) => {
    kit.ord = 0.05 + i * 0.08;
    place(rel, r, 0, 0.3, (x, y, z) => { lamp(kit); pools.push([x, z, 0.62, kit.ord]); });
  });
  kit.ord = 0;
  place(-0.6, 3.62, Math.PI + 0.35, 0.35, () => snowman(kit));

  // 铁轨
  const railN = 84;
  for (let i = 0; i < railN; i++) {
    const a = (i / railN) * TAU;
    kit.add("matte", box(0.27, 0.018, 0.05), 0x3a2618, { p: [Math.sin(a) * TRACK_R, TRACK_Y - 0.006, Math.cos(a) * TRACK_R], r: [0, a + Math.PI / 2, 0] });
  }
  for (const dr of [-0.085, 0.085]) kit.add("metal", new THREE.TorusGeometry(TRACK_R + dr, 0.008, 5, 160), 0x9aa3b5, { p: [0, TRACK_Y + 0.012, 0], r: [Math.PI / 2, 0, 0] });

  // 冰湖
  const pondAt = spot(0.66, 4.35), POND_R = 0.92, pondY = groundHeight(pondAt.x, pondAt.z) + 0.055;
  keepOut.push([pondAt.x, pondAt.z, POND_R + 0.1]);
  {
    const s = new THREE.Shape();
    for (let i = 0; i <= 60; i++) {
      const a = (i / 60) * TAU, r = POND_R * (1 + 0.07 * Math.sin(a * 3 + 1) + 0.05 * Math.sin(a * 5));
      s[i ? "lineTo" : "moveTo"](Math.cos(a) * r, Math.sin(a) * r);
    }
    const ice = new THREE.Mesh(new THREE.ShapeGeometry(s, 24).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x4d7fae, roughness: 0.16, metalness: 0.25, envMap: stage.envTex, envMapIntensity: 0.32 }));
    ice.position.set(pondAt.x, pondY, pondAt.z);
    ice.receiveShadow = true;
    group.add(ice);
    // 岸边一圈堆起来的雪
    for (let i = 0; i < 44; i++) {
      const a = (i / 44) * TAU, r = POND_R * (1.03 + 0.07 * Math.sin(a * 3 + 1) + 0.05 * Math.sin(a * 5));
      kit.add("matte", ball(0.09, 8), SNOW, { p: [pondAt.x + Math.cos(a) * r, pondY - 0.03, pondAt.z - Math.sin(a) * r], s: [1.2 + rand() * 0.5, 0.55 + rand() * 0.35, 1.2 + rand() * 0.5] });
    }
  }
  const skaters = [skater(0xb3202a, 0xf2e6c8), skater(0x25549a, 0xe7bd5b)].map((k) => { const g = k.build(mats); group.add(g); return g; });

  group.add(kit.build(mats));

  // ---------------------------------------------------------------- 村里的小松树
  {
    const spots = [];
    for (let tries = 0; spots.length < 64 && tries < 4000; tries++) {
      const rel = rand() * TAU, r = 3.05 + Math.sqrt(rand()) * 2.75, { x, z } = spot(rel, r);
      const front = Math.cos(rel); // 正前方留空，不挡树
      const h = lerp(0.5, 1.35, rand()) * (front > 0.55 ? 0.55 : 1);
      if (front > 0.72 && rand() < 0.65) continue;
      if (Math.hypot(x, z) > 5.72 - h * 0.12) continue;
      if (keepOut.some(([kx, kz, kr]) => Math.hypot(x - kx, z - kz) < kr + 0.12)) continue;
      if (spots.some((s) => Math.hypot(x - s.x, z - s.z) < 0.34)) continue;
      spots.push({ x, z, h });
    }
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
    for (let v = 0; v < 2; v++) {
      const list = spots.filter((_, i) => i % 2 === v);
      const mesh = new THREE.InstancedMesh(makePineGeometry(mulberry32(40 + v), { tiers: 9, snow: 0.95 }), mat, list.length);
      list.forEach((t, i) => {
        p.set(t.x, groundHeight(t.x, t.z) - 0.02, t.z);
        q.setFromAxisAngle(UP, rand() * TAU);
        mesh.setMatrixAt(i, m.compose(p, q, s.set(t.h * 1.12, t.h, t.h * 1.12)));
      });
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    }
  }
  pools.slice(0, MAX_POOLS).forEach((p, i) => stage.groundU.uPools.value[i].set(...p));

  // ---------------------------------------------------------------- 炊烟：每缕烟的一生都在着色器里算
  const smokeMat = (extraV, uniforms) =>
    new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uTime: U.uTime, uLit: U.uLit, uScale: { value: 1 }, ...uniforms },
      vertexShader: /* glsl */ `
        attribute vec3 aSeed; uniform float uTime, uScale, uLit; varying float vA; varying vec3 vC;
        ${extraV}`,
      fragmentShader: /* glsl */ `
        varying float vA; varying vec3 vC;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = exp(-d * d * 3.2) - 0.04;
          if (a * vA < 0.003) discard;
          gl_FragColor = vec4(vC, a * vA);
        }`,
    });
  const scaled = [];
  const cloud = (list, per, mat) => {
    const n = list.length * per, pos = new Float32Array(n * 3), seed = new Float32Array(n * 3);
    list.forEach((o, i) => { for (let k = 0; k < per; k++) { pos.set(o, (i * per + k) * 3); seed.set([(k + rand()) / per, rand(), i], (i * per + k) * 3); } });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aSeed", new THREE.BufferAttribute(seed, 3));
    const pts = new THREE.Points(g, mat);
    pts.frustumCulled = false; pts.renderOrder = 6;
    scaled.push(mat.uniforms.uScale);
    group.add(pts);
    return pts;
  };
  cloud(smokes, 26, smokeMat(/* glsl */ `
    void main() {
      float age = fract(uTime * 0.07 + aSeed.x);
      vec3 p = position;
      p.y += age * 1.15;
      p.x += 0.32 * age * age + sin(age * 7.0 + aSeed.y * 6.0 + uTime * 0.3) * 0.05 * age;
      p.z += cos(age * 6.0 + aSeed.y * 9.0) * 0.05 * age;
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      gl_PointSize = (0.07 + age * 0.34) * uScale / -mv.z;
      gl_Position = projectionMatrix * mv;
      vA = 0.17 * smoothstep(0.0, 0.08, age) * (1.0 - smoothstep(0.35, 1.0, age)) * uLit;
      vC = vec3(0.50, 0.55, 0.70);
    }`, {}));

  // ---------------------------------------------------------------- 小火车
  const TRAIN_SPEED = 0.23; // 弧度/秒
  const cars = [];
  {
    const k = [new Kit(), new Kit(), new Kit(), new Kit()];
    locomotive(k[0]);
    wagon(k[1], 0x1f5a34, (q) => { for (let i = 0; i < 16; i++) q.add("matte", ball(0.03, 6), 0x0e0e12, { p: [(rand() - 0.5) * 0.12, 0.18 + rand() * 0.02, (rand() - 0.5) * 0.22] }); });
    wagon(k[2], 0xa8161f, (q) => { present(q, -0.03, -0.07, 0.09, 0xf1ead9, 0xa3141f); present(q, 0.035, 0.05, 0.075, 0x2e6fb0, 0xf6f1e4); });
    wagon(k[3], 0x243a66, (q) => { present(q, 0.02, -0.04, 0.1, 0xd9a334, 0xa3141f); present(q, -0.04, 0.08, 0.06, 0x1f5a34, 0xe7bd5b); });
    let back = 0;
    k.forEach((kk, i) => {
      const g = kk.build(mats, { shadow: false });
      back += i === 0 ? 0 : i === 1 ? 0.4 : 0.34;
      g.userData.off = back / TRACK_R;
      cars.push(g);
      group.add(g);
    });
  }
  const pickTrain = cars[0];
  const steamU = { uTrainA: { value: 0 }, uSpeed: { value: TRAIN_SPEED } };
  cloud([[0, 0, 0]], 34, smokeMat(/* glsl */ `
    uniform float uTrainA, uSpeed;
    void main() {
      float age = fract(uTime * 0.42 + aSeed.x), sec = age / 0.42;
      float a = uTrainA - sec * uSpeed + 0.06;
      float r = ${TRACK_R.toFixed(2)};
      vec3 p = vec3(sin(a) * r, ${(TRACK_Y + 0.33).toFixed(2)}, cos(a) * r);
      p += vec3(sin(aSeed.y * 40.0), 0.0, cos(aSeed.y * 40.0)) * 0.05 * age;
      p.y += 0.3 * sqrt(age);
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      gl_PointSize = (0.05 + age * 0.24) * uScale / -mv.z;
      gl_Position = projectionMatrix * mv;
      vA = 0.3 * smoothstep(0.0, 0.05, age) * (1.0 - age) * uLit;
      vC = vec3(0.72, 0.76, 0.88);
    }`, steamU));

  // ---------------------------------------------------------------- 雪橇：隔一阵子绕着树顶飞一圈，拖着一道金粉
  const sleigh = sleighKit().build(mats, { shadow: false });
  sleigh.scale.setScalar(0.8);
  sleigh.visible = false;
  sleigh.traverse((o) => { o.frustumCulled = false; });
  group.add(sleigh);
  const PASS = 15, sl = { t: -1, next: 26, start: 0 };
  const sleighPos = (f, out) => {
    // f 0..1：从山后飞来，绕过树顶，再飞走。全程都在玻璃里面
    const a = sl.start + f * TAU * 0.92, r = 3.7 + 0.55 * Math.cos(f * TAU);
    const y = 4.15 + 1.05 * Math.sin(f * Math.PI) + 0.16 * Math.sin(f * 21);
    return out.set(Math.sin(a) * r, y, Math.cos(a) * r);
  };
  const dustN = 420, dustPos = new Float32Array(dustN * 3), dustA = new Float32Array(dustN), dustSeed = Float32Array.from({ length: dustN * 3 }, () => rand() - 0.5);
  const dustG = new THREE.BufferGeometry();
  dustG.setAttribute("position", new THREE.BufferAttribute(dustPos, 3));
  dustG.setAttribute("aA", new THREE.BufferAttribute(dustA, 1));
  const dustM = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uScale: { value: 1 } },
    vertexShader: "attribute float aA; uniform float uScale; varying float vA; void main() { vA = aA; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = 0.075 * uScale / -mv.z; gl_Position = aA < 0.01 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv; }",
    fragmentShader: "varying float vA; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vec3(1.0, 0.72, 0.32) * 1.5 * exp(-d * d * 7.0) * vA, 1.0); }",
  });
  scaled.push(dustM.uniforms.uScale);
  const dust = new THREE.Points(dustG, dustM);
  dust.frustumCulled = false; dust.renderOrder = 7; dust.visible = false;
  group.add(dust);

  const setScale = (w, h, pr) => { const v = (h * pr * 0.5) / Math.tan((stage.camera.fov * Math.PI) / 360); for (const u of scaled) u.value = v; };
  stage.onResize(setScale);
  setScale(window.innerWidth, window.innerHeight, stage.pixelRatio);

  // ---------------------------------------------------------------- 每帧
  const state = { lit: 0, onSleigh: null };
  const p0 = new THREE.Vector3(), p1 = new THREE.Vector3();
  let trainA = HOME_ANG - 1.1, hop = 0;

  function update(elapsed, dt, { calm = false } = {}) {
    U.uTime.value = elapsed;
    U.uLit.value = state.lit;
    stage.groundU.uVillage.value = state.lit;

    trainA = (trainA + dt * TRAIN_SPEED * smoothstep(0.05, 0.5, state.lit)) % TAU;
    hop = Math.max(0, hop - dt * 1.6);
    cars.forEach((c, i) => {
      const a = trainA - c.userData.off;
      c.position.set(Math.sin(a) * TRACK_R, TRACK_Y + 0.006 + Math.abs(Math.sin(hop * 9 + i)) * hop * 0.05, Math.cos(a) * TRACK_R);
      c.rotation.set(0, a + Math.PI / 2, Math.sin(elapsed * 7 + i) * 0.006);
    });
    steamU.uTrainA.value = trainA;
    const ha = trainA + 0.09;
    stage.groundU.uTrain.value.set(Math.sin(ha) * TRACK_R, Math.cos(ha) * TRACK_R, Math.cos(ha), -Math.sin(ha));

    // 两个人在湖面上滑 8 字
    skaters.forEach((s, i) => {
      const t = elapsed * 0.62 + i * 2.4, R = POND_R * 0.62;
      const at = (q, out) => out.set(pondAt.x + Math.sin(q) * R, pondY, pondAt.z + Math.sin(q * 2) * R * 0.62);
      at(t, p0); at(t + 0.03, p1);
      s.position.copy(p0);
      s.rotation.set(0, Math.atan2(p1.x - p0.x, p1.z - p0.z), 0);
      s.rotateZ(Math.cos(t * 2) * 0.16);
    });

    // 雪橇
    if (sl.t < 0) {
      if (!calm && state.lit > 0.9) sl.next -= dt;
      if (sl.next <= 0) launchSleigh();
    } else {
      sl.t += dt / PASS;
      const f = sl.t;
      const show = smoothstep(0, 0.05, f) * (1 - smoothstep(0.95, 1, f));
      sleigh.visible = f < 1;
      sleigh.scale.setScalar(Math.max(0.001, show) * 0.8);
      sleighPos(f, p0); sleighPos(f + 0.004, p1);
      sleigh.position.copy(p0);
      sleigh.up.set(-p0.x * 0.12, 1, -p0.z * 0.12).normalize();
      stage.world.localToWorld(p1);
      sleigh.lookAt(p1);
      for (let i = 0; i < dustN; i++) {
        const age = i / dustN, ff = f - 0.006 - age * 0.24;
        if (ff < 0 || ff > 1) { dustA[i] = 0; continue; }
        sleighPos(ff, p1);
        const sp = 0.05 + age * 0.34;
        dustPos[i * 3] = p1.x + dustSeed[i * 3] * sp;
        dustPos[i * 3 + 1] = p1.y + 0.05 + dustSeed[i * 3 + 1] * sp - age * age * 0.45;
        dustPos[i * 3 + 2] = p1.z + dustSeed[i * 3 + 2] * sp;
        dustA[i] = Math.pow(1 - age, 1.6) * (0.45 + 0.55 * Math.sin(elapsed * 9 + i * 2.1)) * 0.9;
      }
      dustG.attributes.position.needsUpdate = dustG.attributes.aA.needsUpdate = true;
      if (f > 1.25) { sl.t = -1; sl.next = 48 + rand() * 30; dust.visible = false; sleigh.visible = false; }
    }
  }
  function launchSleigh() {
    if (sl.t >= 0) return;
    const c = stage.camera.position;
    sl.start = Math.atan2(c.x, c.z) + Math.PI * 1.08; // 从镜头对面的山后出来
    sl.t = 0;
    dust.visible = true;
    state.onSleigh?.(PASS);
  }

  const hit = new THREE.Mesh(new THREE.SphereGeometry(0.32), new THREE.MeshBasicMaterial());
  /** 点到火车了吗。 */
  function pickTrainAt(ray) {
    return cars.some((c) => { hit.position.copy(c.position).setY(c.position.y + 0.15); hit.updateMatrixWorld(); return ray.intersectObject(hit, false).length > 0; });
  }

  return { group, state, update, launchSleigh, pickTrain: pickTrainAt, bump() { hop = 1; }, train: pickTrain, pools };
}
