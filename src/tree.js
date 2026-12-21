import * as THREE from "three";
import { mulberry32, clamp, lerp, smoothstep } from "./util.js";

/* 程序化建模的冷杉：
 *   树干 → 一轮一轮的主枝（先垂后翘）→ 主枝两侧的羽状小枝 → 每根细枝上螺旋排列的针叶。
 * 针叶是真几何体：一根细枝 = 约 22 根三棱针 + 一段细梗，整树约一万根细枝用 InstancedMesh 画。
 */

export const TREE = { H: 4.5, y0: 0.66, yTop: 4.36, Rmax: 1.62 };

const UP = new THREE.Vector3(0, 1, 0);
const XA = new THREE.Vector3(1, 0, 0);
const DEG = Math.PI / 180;
const TWIG_LEN = 0.2;
const SPACING = 0.098; // 细枝间距：越小越密、面数越多

/** 把很多根锥形管子攒进同一个几何体（树干、枝条）。 */
class TubeBuilder {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.idx = []; }
  add(points, radiusFn, sides, uRepeat = 1) {
    const base = this.pos.length / 3, n = points.length;
    const T = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3(), nr = new THREE.Vector3();
    let len = 0;
    for (let i = 0; i < n; i++) {
      T.subVectors(points[Math.min(i + 1, n - 1)], points[Math.max(i - 1, 0)]).normalize();
      N.crossVectors(T, Math.abs(T.y) > 0.92 ? XA : UP).normalize();
      B.crossVectors(T, N);
      if (i > 0) len += points[i].distanceTo(points[i - 1]);
      const r = radiusFn(i / (n - 1));
      for (let k = 0; k <= sides; k++) {
        const a = (k / sides) * Math.PI * 2;
        nr.copy(N).multiplyScalar(Math.cos(a)).addScaledVector(B, Math.sin(a));
        this.pos.push(points[i].x + nr.x * r, points[i].y + nr.y * r, points[i].z + nr.z * r);
        this.nor.push(nr.x, nr.y, nr.z);
        this.uv.push((k / sides) * uRepeat, len * 2.4);
      }
    }
    for (let i = 0; i < n - 1; i++) {
      for (let k = 0; k < sides; k++) {
        const a = base + i * (sides + 1) + k, b = a + 1, c = a + sides + 1, d = c + 1;
        this.idx.push(a, b, c, b, d, c);
      }
    }
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    return g;
  }
}

/** 一根带针叶的细枝，沿 +Y 生长，局部 +Z 是「朝上」的一面（下面的针叶更短更贴）。 */
function makeTwigGeometry(rand, needleCount) {
  const pos = [], nor = [], col = [], idx = [];
  const sides = 4;
  for (let ring = 0; ring < 2; ring++) {
    const y = ring * TWIG_LEN, r = ring ? 0.002 : 0.0056;
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      pos.push(Math.cos(a) * r, y, Math.sin(a) * r);
      nor.push(Math.cos(a), 0, Math.sin(a));
      col.push(0.9, 0.5, 0.28);
    }
  }
  for (let k = 0; k < sides; k++) {
    const a = k, b = (k + 1) % sides, c = sides + k, d = sides + ((k + 1) % sides);
    idx.push(a, c, b, b, c, d);
  }

  const d = new THREE.Vector3(), u = new THREE.Vector3(), w = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < needleCount; i++) {
    const f = (i + 0.5) / needleCount;
    const h = 0.012 + f * (TWIG_LEN - 0.014);
    const phi = i * 2.39996 + rand() * 0.6;
    const tilt = lerp(1.02, 0.42, f * f) + (rand() - 0.5) * 0.26; // 越靠梢头越收拢
    d.set(Math.sin(tilt) * Math.cos(phi), Math.cos(tilt), Math.sin(tilt) * Math.sin(phi));
    const under = d.z < 0;
    if (under) d.z *= 0.38;
    d.normalize();
    const len = (0.058 + rand() * 0.024) * lerp(1.0, 0.7, f) * (under ? 0.8 : 1);
    u.crossVectors(d, Math.abs(d.y) > 0.9 ? XA : UP).normalize();
    w.crossVectors(d, u);
    const rb = 0.0047;
    const vi = pos.length / 3;
    const shade = 0.8 + rand() * 0.4;
    const fresh = lerp(0.85, 1.25, f); // 梢头是新芽，颜色更亮更黄绿
    const a0 = rand() * 6.28;
    for (let k = 0; k < 3; k++) {
      const a = a0 + (k * Math.PI * 2) / 3;
      n.copy(u).multiplyScalar(Math.cos(a)).addScaledVector(w, Math.sin(a));
      pos.push(n.x * rb, h + n.y * rb, n.z * rb);
      n.addScaledVector(d, 0.3).normalize();
      nor.push(n.x, n.y, n.z);
      col.push(0.5 * shade, 0.52 * shade, 0.5 * shade);
    }
    pos.push(d.x * len, h + d.y * len, d.z * len);
    n.copy(d).addScaledVector(UP, 0.0).normalize();
    nor.push(n.x, n.y, n.z);
    col.push(1.08 * shade * fresh, 1.16 * shade * fresh, 0.86 * shade * fresh);
    idx.push(vi, vi + 1, vi + 3, vi + 1, vi + 2, vi + 3, vi + 2, vi, vi + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

function makeBarkTexture() {
  const rand = mulberry32(5);
  const c = document.createElement("canvas");
  c.width = 256; c.height = 512;
  const g = c.getContext("2d");
  g.fillStyle = "#6b4d38";
  g.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 900; i++) {
    const x = rand() * 256, y = rand() * 512, len = 20 + rand() * 90, w = 1 + rand() * 3.5;
    const l = 18 + rand() * 38;
    g.strokeStyle = `hsla(${22 + rand() * 12}, ${25 + rand() * 20}%, ${l}%, ${0.35 + rand() * 0.4})`;
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(x, y);
    g.bezierCurveTo(x + (rand() - 0.5) * 10, y + len * 0.3, x + (rand() - 0.5) * 10, y + len * 0.7, x + (rand() - 0.5) * 8, y + len);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/* 生长：uGrow 从 0 到 1，树从下往上、从树干往外一层层舒展开。
 * 每个点按「它在树上的高度和离树干的距离」决定什么时候轮到自己。 */
const GROW_GLSL = /* glsl */ `
  uniform float uGrow;
  float growK(vec3 p) {
    float t = clamp((uGrow * 1.02 - clamp(p.y / 4.5, 0.0, 1.0) * 0.66 - length(p.xz) * 0.07) / 0.22, 0.0, 1.0);
    float u = t - 1.0;
    return t <= 0.0 ? 0.0 : 1.0 + 1.9 * u * u * u + 0.9 * u * u;
  }`;
const GROW_PROJECT = /* glsl */ `
  vec4 mvPosition = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    mvPosition = instanceMatrix * mvPosition;
    float gk2 = growK(instanceMatrix[3].xyz);
  #else
    float gk2 = growK(mvPosition.xyz);
  #endif
  mvPosition.xz *= gk2;
  mvPosition = modelViewMatrix * mvPosition;
  gl_Position = projectionMatrix * mvPosition;`;

/** 给材质加上：细枝随风轻颤、朝上的面积雪、被灯串就近染亮（aGlow 由灯串按距离烘进每根细枝）。 */
export function applyFoliageShader(mat, U, { clump = false } = {}) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute vec4 aGlow;
        ${clump ? "attribute float aThresh;" : ""}
        varying vec3 vGlow; varying vec3 vWN; varying float vHash;
        uniform float uTime, uWipe, uSway, uSnow;
        uniform vec2 uPulse[4];
        ${GROW_GLSL}`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vHash = 0.5;
        #ifdef USE_INSTANCING
          vec3 ip = instanceMatrix[3].xyz;
          vHash = fract(sin(dot(ip, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
          ${
            clump
              ? "transformed *= smoothstep(aThresh, aThresh + 0.3, uSnow);"
              : `float ph = vHash * 6.2831 + ip.y * 1.7;
                 float bend = position.y * position.y * uSway;
                 transformed.x += sin(uTime * 2.3 + ph) * bend;
                 transformed.z += cos(uTime * 1.9 + ph * 1.3) * bend;`
          }
          transformed *= growK(ip);
        #endif
        vGlow = aGlow.rgb * clamp((uWipe * 1.25 - aGlow.a) * 6.0, 0.0, 1.0);
        #ifdef USE_INSTANCING
        {
          // 音符响起时，那一圈高度的枝叶跟着亮一下
          float pl = 0.0;
          for (int i = 0; i < 4; i++) { float dy = (ip.y - uPulse[i].x) * 3.6; pl += exp(-dy * dy) * uPulse[i].y; }
          vGlow *= 1.0 + pl;
        }
        #endif`
      )
      .replace("#include <defaultnormal_vertex>", "#include <defaultnormal_vertex>\nvWN = inverseTransformDirection(transformedNormal, viewMatrix);")
      .replace("#include <project_vertex>", GROW_PROJECT);
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vGlow; varying vec3 vWN; varying float vHash;
        uniform float uSnow, uGlowK;`
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        ${
          clump
            ? ""
            : `float snowK = smoothstep(0.42, 0.92, normalize(vWN).y) * smoothstep(0.12, 1.0, uSnow * (0.45 + 1.0 * vHash));
               diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.91, 1.0), snowK * 0.88);`
        }`
      )
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vGlow * uGlowK * (diffuseColor.rgb + 0.012);");
  };
  mat.customProgramCacheKey = () => (clump ? "foliage-clump" : "foliage");
}

export function buildTree(seed = 20261225) {
  const rand = mulberry32(seed);
  const R = (a, b) => a + rand() * (b - a);
  const group = new THREE.Group();
  group.name = "tree";

  const wood = new TubeBuilder();
  const twigs = []; // [x,y,z, dx,dy,dz, scale]
  const tips = []; // 枝梢：挂彩球用
  const snowSpots = [];

  const p = new THREE.Vector3(), T = new THREE.Vector3(), side = new THREE.Vector3(), dir = new THREE.Vector3();
  const pb = new THREE.Vector3(), dirB = new THREE.Vector3(), sideB = new THREE.Vector3();

  const addTwig = (pos, d, scale) => twigs.push(pos.x, pos.y, pos.z, d.x, d.y, d.z, scale);

  function growBranch(y, phi, Rl, t, main) {
    const a = lerp(-0.42, 0.62, Math.pow(clamp(t, 0, 1), 1.2)) + R(-0.05, 0.05); // 下层先下垂，上层往上举
    const b = lerp(0.32, 0.08, t); // 梢头上翘
    const wob = R(-0.14, 0.14);
    const N = Math.max(4, Math.round(Rl / 0.11));
    const pts = [];
    for (let i = 0; i <= N; i++) {
      const s = i / N;
      const r = 0.03 + (Rl - 0.03) * s;
      const ang = phi + wob * s * s;
      pts.push(new THREE.Vector3(Math.cos(ang) * r, y + Rl * (a * s + b * s * s), Math.sin(ang) * r));
    }
    const r0 = 0.011 + Rl * 0.013;
    wood.add(pts, (s) => lerp(r0, 0.0042, Math.pow(s, 0.8)), 5);

    const cum = [0];
    for (let i = 1; i <= N; i++) cum[i] = cum[i - 1] + pts[i].distanceTo(pts[i - 1]);
    const Lb = cum[N];
    const sample = (dist, outP, outT) => {
      let i = 1;
      while (i < N && cum[i] < dist) i++;
      const f = clamp((dist - cum[i - 1]) / (cum[i] - cum[i - 1]), 0, 1);
      outP.lerpVectors(pts[i - 1], pts[i], f);
      outT.subVectors(pts[i], pts[i - 1]).normalize();
    };
    const levelScale = lerp(1.0, 0.72, clamp(t, 0, 1));

    // 主枝上的细枝：左右成对，隔一个再向上长一根
    let j = 0;
    for (let dist = Math.max(0.12, Lb * 0.14); dist < Lb - 0.03; dist += SPACING * R(0.85, 1.15), j++) {
      sample(dist, p, T);
      const s = dist / Lb;
      side.crossVectors(T, UP).normalize();
      const sc = lerp(1.06, 0.8, s) * levelScale * R(0.88, 1.12);
      for (const sg of [-1, 1]) {
        const al = (52 + R(-9, 9)) * DEG;
        dir.copy(T).multiplyScalar(Math.cos(al)).addScaledVector(side, sg * Math.sin(al));
        dir.y += R(0.02, 0.28);
        addTwig(p, dir.normalize(), sc);
      }
      if (j % 2 === 0) {
        dir.copy(T).multiplyScalar(0.75).addScaledVector(UP, 0.6).addScaledVector(side, R(-0.25, 0.25));
        addTwig(p, dir.normalize(), sc * 0.92);
        if (s > 0.3 && rand() < (main ? 0.5 : 0.3)) snowSpots.push(p.x, p.y + 0.012, p.z, T.x, T.z, levelScale * lerp(1.1, 0.75, s));
      }
    }
    sample(Lb, p, T);
    dir.copy(T).addScaledVector(UP, 0.12).normalize();
    addTwig(p, dir, levelScale * 1.02);
    tips.push({ p: p.clone(), t, main });

    // 羽状小枝：从主枝两侧交替斜出
    let q = 0;
    for (let dist = Lb * 0.28 + R(0, 0.08); dist < Lb * 0.9; dist += (main ? 0.2 : 0.25) * R(0.85, 1.2), q++) {
      sample(dist, p, T);
      const sg = q % 2 ? 1 : -1;
      side.crossVectors(T, UP).normalize();
      const lb = clamp(0.4 * (Lb - dist) + 0.1, 0.1, 0.52) * R(0.85, 1.1);
      const al = 44 * DEG;
      dirB.copy(T).multiplyScalar(Math.cos(al)).addScaledVector(side, sg * Math.sin(al));
      dirB.y += R(-0.12, 0.06);
      dirB.normalize();
      const p0 = p.clone();
      const lift = lb * 0.09;
      const at = (d2, out) => out.copy(p0).addScaledVector(dirB, d2).addScaledVector(UP, lift * (d2 / lb) * (d2 / lb));
      wood.add([p0, at(lb * 0.5, new THREE.Vector3()), at(lb, new THREE.Vector3())], (s) => lerp(0.0062, 0.003, s), 4);
      sideB.crossVectors(dirB, UP).normalize();
      const scB = lerp(0.95, 0.78, dist / Lb) * levelScale;
      let m = 0;
      for (let d2 = 0.055; d2 < lb - 0.02; d2 += SPACING * R(0.9, 1.15), m++) {
        at(d2, pb);
        for (const s2 of [-1, 1]) {
          const al2 = (50 + R(-9, 9)) * DEG;
          dir.copy(dirB).multiplyScalar(Math.cos(al2)).addScaledVector(sideB, s2 * Math.sin(al2));
          dir.y += R(0.02, 0.26);
          addTwig(pb, dir.normalize(), scB * R(0.85, 1.08));
        }
        if (m % 2 === 1) {
          dir.copy(dirB).multiplyScalar(0.7).addScaledVector(UP, 0.65);
          addTwig(pb, dir.normalize(), scB * 0.85);
        }
      }
      at(lb, pb);
      dir.copy(dirB).addScaledVector(UP, 0.15).normalize();
      addTwig(pb, dir, scB);
      if (lb > 0.2) tips.push({ p: pb.clone(), t, main: false });
    }
  }

  // ---- 一轮一轮往上长
  const levels = 25;
  const yA = TREE.y0, yB = TREE.yTop - 0.1;
  const dy = (yB - yA) / (levels - 1);
  for (let i = 0; i < levels; i++) {
    const t = i / (levels - 1);
    const y = lerp(yA, yB, t);
    const Rl = TREE.Rmax * Math.pow(1 - t, 0.9) * R(0.93, 1.05) + 0.1;
    const n = Math.round(lerp(12, 4, Math.pow(t, 0.8)));
    const off = R(0, 6.283);
    for (let k = 0; k < n; k++) growBranch(y + R(-0.03, 0.03), off + ((k + R(-0.22, 0.22)) / n) * 6.283, Rl * R(0.9, 1.05), t, true);
    if (i < levels - 1) {
      // 两轮之间补一圈短枝，把树干遮住、把空隙填满
      const n2 = Math.round(lerp(8, 3, t));
      const off2 = R(0, 6.283);
      for (let k = 0; k < n2; k++) growBranch(y + dy * 0.5 + R(-0.03, 0.03), off2 + ((k + R(-0.25, 0.25)) / n2) * 6.283, Rl * R(0.5, 0.74), t + 0.5 / (levels - 1), false);
    }
  }
  // 树尖：一根顶芽 + 两圈斜向上的细枝
  p.set(0, TREE.yTop + 0.02, 0);
  addTwig(p, UP, 0.9);
  for (const [yy, lean, cnt] of [[TREE.yTop - 0.03, 0.55, 5], [TREE.yTop - 0.14, 0.95, 6]]) {
    for (let k = 0; k < cnt; k++) {
      const a = (k / cnt) * 6.283 + yy * 5;
      dir.set(Math.cos(a) * Math.sin(lean), Math.cos(lean), Math.sin(a) * Math.sin(lean));
      p.set(0, yy, 0);
      addTwig(p, dir, 0.75);
    }
  }

  // ---- 树干
  const trunkPts = [];
  for (let i = 0; i <= 16; i++) trunkPts.push(new THREE.Vector3(0, lerp(-0.35, TREE.yTop + 0.1, i / 16), 0));
  const trunkB = new TubeBuilder();
  trunkB.add(trunkPts, (s) => lerp(0.135, 0.012, Math.pow(s, 0.85)) + 0.06 * Math.pow(1 - clamp(s / 0.14, 0, 1), 2), 14, 2);
  const bark = makeBarkTexture();
  const woodMat = new THREE.MeshStandardMaterial({ map: bark, bumpMap: bark, bumpScale: 1.2, roughness: 0.95, color: 0x9a7a62 });
  const trunk = new THREE.Mesh(trunkB.build(), woodMat);
  const branches = new THREE.Mesh(wood.build(), woodMat);
  trunk.castShadow = branches.castShadow = true;
  trunk.receiveShadow = branches.receiveShadow = true;
  group.add(trunk, branches);

  // ---- 轮廓表：任意高度上树冠的外半径（灯串、珠链、照片都贴着它放）
  const mainTips = tips.filter((tp) => tp.main);
  let yMin = Infinity, yMax = -Infinity;
  for (const tp of mainTips) { yMin = Math.min(yMin, tp.p.y); yMax = Math.max(yMax, tp.p.y); }
  const BIN = 0.14, bins = Math.ceil((yMax - yMin) / BIN) + 1;
  let table = new Array(bins).fill(0);
  for (const tp of mainTips) {
    const bi = Math.round((tp.p.y - yMin) / BIN);
    table[bi] = Math.max(table[bi], Math.hypot(tp.p.x, tp.p.z) + 0.06);
  }
  for (let i = 0; i < bins; i++) {
    if (table[i] > 0) continue;
    let l = i - 1, r = i + 1;
    while (r < bins && table[r] === 0) r++;
    table[i] = l >= 0 && r < bins ? lerp(table[l], table[r], (i - l) / (r - l)) : l >= 0 ? table[l] : table[Math.min(r, bins - 1)];
  }
  for (let pass = 0; pass < 2; pass++) table = table.map((v, i) => (table[Math.max(i - 1, 0)] + 2 * v + table[Math.min(i + 1, bins - 1)]) / 4);
  const yTableTop = yMin + (bins - 1) * BIN;
  function hullRadius(y) {
    if (y <= yMin) return table[0] * clamp(1 - (yMin - y) / 0.3, 0, 1);
    if (y >= yTableTop) return lerp(table[bins - 1], 0.02, clamp((y - yTableTop) / Math.max(0.05, TREE.H - yTableTop), 0, 1));
    const f = (y - yMin) / BIN, i = Math.floor(f);
    return lerp(table[i], table[i + 1], f - i);
  }

  // ---- 细枝实例
  const U = {
    uTime: { value: 0 }, uWipe: { value: 0 }, uSway: { value: 0.05 }, uSnow: { value: 0.5 }, uGlowK: { value: 0 },
    uGrow: { value: 1 }, uPulse: { value: Array.from({ length: 4 }, () => new THREE.Vector2(0, 0)) },
  };
  woodMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uGrow: U.uGrow });
    sh.vertexShader = sh.vertexShader.replace("#include <common>", `#include <common>\n${GROW_GLSL}`).replace("#include <project_vertex>", GROW_PROJECT);
  };
  const needleMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0 });
  applyFoliageShader(needleMat, U);

  const VARIANTS = 3;
  const twigCount = twigs.length / 7;
  const buckets = Array.from({ length: VARIANTS }, () => []);
  for (let i = 0; i < twigCount; i++) buckets[Math.floor(rand() * VARIANTS)].push(i);

  const m4 = new THREE.Matrix4(), bx = new THREE.Vector3(), by = new THREE.Vector3(), bz = new THREE.Vector3(), color = new THREE.Color();
  const twigMeshes = [];
  for (let v = 0; v < VARIANTS; v++) {
    const list = buckets[v];
    const geo = makeTwigGeometry(rand, 22);
    const mesh = new THREE.InstancedMesh(geo, needleMat, list.length);
    const centers = new Float32Array(list.length * 3);
    list.forEach((ti, k) => {
      const o = ti * 7;
      const sc = twigs[o + 6];
      by.set(twigs[o + 3], twigs[o + 4], twigs[o + 5]);
      bx.crossVectors(by, Math.abs(by.y) > 0.95 ? XA : UP).normalize();
      bz.crossVectors(bx, by);
      m4.makeBasis(bx.multiplyScalar(sc), by.clone().multiplyScalar(sc), bz.multiplyScalar(sc));
      m4.setPosition(twigs[o], twigs[o + 1], twigs[o + 2]);
      mesh.setMatrixAt(k, m4);
      const cx = twigs[o] + by.x * TWIG_LEN * 0.5 * sc, cy = twigs[o + 1] + by.y * TWIG_LEN * 0.5 * sc, cz = twigs[o + 2] + by.z * TWIG_LEN * 0.5 * sc;
      centers.set([cx, cy, cz], k * 3);
      // 越靠树心越暗（假环境光遮蔽），这是「有体积感」的关键
      const rf = Math.hypot(cx, cz) / Math.max(hullRadius(cy), 0.16);
      const ao = lerp(0.3, 1.0, smoothstep(0.25, 0.95, rf));
      color.setHSL(0.37 + R(-0.03, 0.035), 0.58 + R(-0.08, 0.1), (0.25 + R(-0.035, 0.05)) * ao);
      mesh.setColorAt(k, color);
    });
    geo.setAttribute("aGlow", new THREE.InstancedBufferAttribute(new Float32Array(list.length * 4), 4));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.userData.centers = centers;
    twigMeshes.push(mesh);
    group.add(mesh);
  }

  // ---- 枝头积雪：一团团压在枝条上面，随「积雪」参数由少到多长出来
  const snowCount = snowSpots.length / 6;
  const clumpGeo = new THREE.IcosahedronGeometry(1, 2);
  {
    const P = clumpGeo.attributes.position;
    for (let i = 0; i < P.count; i++) {
      let x = P.getX(i), y = P.getY(i), z = P.getZ(i);
      const bump = 1 + 0.22 * Math.sin(x * 5.1 + z * 3.3) * Math.cos(z * 4.7 - y * 2.0);
      x *= bump; z *= bump;
      y = y > 0 ? y * 0.55 : y * 0.22;
      P.setXYZ(i, x, y, z);
    }
    clumpGeo.computeVertexNormals();
  }
  const clumpMat = new THREE.MeshStandardMaterial({ color: 0xf2f6ff, roughness: 0.95 });
  applyFoliageShader(clumpMat, U, { clump: true });
  const clumps = new THREE.InstancedMesh(clumpGeo, clumpMat, snowCount);
  const clumpCenters = new Float32Array(snowCount * 3);
  const thresh = new Float32Array(snowCount);
  const quat = new THREE.Quaternion(), scl = new THREE.Vector3();
  for (let i = 0; i < snowCount; i++) {
    const o = i * 6, k = snowSpots[o + 5];
    p.set(snowSpots[o], snowSpots[o + 1], snowSpots[o + 2]);
    quat.setFromAxisAngle(UP, -Math.atan2(snowSpots[o + 4], snowSpots[o + 3]) + R(-0.3, 0.3));
    scl.set(R(0.07, 0.115) * k, R(0.075, 0.11) * k, R(0.05, 0.075) * k);
    clumps.setMatrixAt(i, m4.compose(p, quat, scl));
    clumpCenters.set([p.x, p.y, p.z], i * 3);
    thresh[i] = 0.08 + rand() * 0.62;
  }
  clumpGeo.setAttribute("aThresh", new THREE.InstancedBufferAttribute(thresh, 1));
  clumpGeo.setAttribute("aGlow", new THREE.InstancedBufferAttribute(new Float32Array(snowCount * 4), 4));
  clumps.userData.centers = clumpCenters;
  clumps.castShadow = false;
  clumps.receiveShadow = true;
  clumps.frustumCulled = false;
  group.add(clumps);

  // ---- 隐形的树冠外壳：拖照片时用它求「落在树的哪儿」
  const lathePts = [];
  for (let y = yMin - 0.3; y <= TREE.H + 0.001; y += 0.08) lathePts.push(new THREE.Vector2(Math.max(hullRadius(y), 0.02), y));
  const hullMesh = new THREE.Mesh(new THREE.LatheGeometry(lathePts, 40), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));

  let triangles = 0;
  for (const mesh of twigMeshes) triangles += (mesh.geometry.index.count / 3) * mesh.count;

  return {
    group, uniforms: U, twigMeshes, clumps, tips, hullRadius, hullMesh,
    glowTargets: [...twigMeshes, clumps],
    stats: { twigs: twigCount, triangles, clumps: snowCount, yMin, yMax },
  };
}
