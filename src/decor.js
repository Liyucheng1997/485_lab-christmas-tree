import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mulberry32, clamp, lerp, smoothstep, radialTexture, backOut } from "./util.js";
import { TREE } from "./tree.js";
import { groundHeight } from "./stage.js";

const UP = new THREE.Vector3(0, 1, 0);

export const PALETTES = {
  warm: { name: "暖白", colors: [0xffb866, 0xffc98a, 0xffa94d] },
  multi: { name: "缤纷", colors: [0xff3b30, 0xffc12e, 0x35d06a, 0x3d8bff, 0xff5fa8] },
  ice: { name: "冰蓝", colors: [0x8fd3ff, 0xe6f5ff, 0x4f9dff] },
  redgold: { name: "红金", colors: [0xff3a26, 0xffb43a, 0xff3a26, 0xffd27a] },
};
export const MODES = { music: "随乐", steady: "常亮", breathe: "呼吸", twinkle: "闪烁", chase: "流水" };

export function createDecor(tree, stage) {
  const rand = mulberry32(4242);
  const R = (a, b) => a + rand() * (b - a);
  const group = new THREE.Group();
  group.name = "decor";
  const { envTex } = stage;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(), col = new THREE.Color();
  const polar = (r, y, a, out = new THREE.Vector3()) => out.set(Math.sin(a) * r, y, Math.cos(a) * r);
  const reflective = []; // 这些材质的反射强度跟着环境和灯光走

  // 装扮：uDress 从 0 到 1，灯泡、彩球、珠链自下而上一颗颗蹦出来
  const dressU = { uDress: { value: 1 } };
  const popIn = (mat) => {
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, dressU);
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uDress;").replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
        {
          vec3 ip = instanceMatrix[3].xyz;
          float jit = fract(sin(dot(ip, vec3(12.9898, 78.233, 37.719))) * 43758.5453) * 0.1;
          float t = clamp((uDress * 1.26 - ip.y / 4.6 * 0.9 - jit) / 0.16, 0.0, 1.0), u = t - 1.0;
          transformed *= t <= 0.0 ? 0.0 : 1.0 + 3.2 * u * u * u + 2.2 * u * u;
        }
        #endif`
      );
    };
    return mat;
  };

  // ================================================================ 灯串
  const bulbsPos = [];
  {
    const STEP = 0.15, PITCH = 0.36;
    let y = tree.stats.yMin + 0.12, th = 0;
    while (y < TREE.yTop - 0.1) {
      const hr = tree.hullRadius(y);
      const r = Math.max(hr * R(0.8, 0.9), 0.05);
      bulbsPos.push(polar(r, y + R(-0.03, 0.03), th));
      const dth = STEP / Math.max(hr, 0.16);
      th += dth;
      y += (PITCH * dth) / (Math.PI * 2);
    }
  }
  const nb = bulbsPos.length;
  const bulbGeo = new THREE.SphereGeometry(0.021, 10, 8);
  bulbGeo.scale(1, 1.45, 1);
  const bulbs = new THREE.InstancedMesh(bulbGeo, popIn(new THREE.MeshBasicMaterial({ toneMapped: false })), nb);
  const sockets = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.008, 0.011, 0.02, 6).translate(0, 0.034, 0),
    popIn(new THREE.MeshStandardMaterial({ color: 0x0f2a18, roughness: 0.7 })),
    nb
  );
  const bulbRand = new Float32Array(nb * 2);
  bulbsPos.forEach((bp, i) => {
    q.setFromEuler(new THREE.Euler(R(-0.55, 0.55), R(0, 6.28), R(-0.55, 0.55))); // 灯头朝上、灯泡自然垂着
    m4.compose(bp, q, s.setScalar(1));
    bulbs.setMatrixAt(i, m4);
    sockets.setMatrixAt(i, m4);
    bulbs.setColorAt(i, col.setRGB(0.02, 0.02, 0.02));
    bulbRand[i * 2] = rand();
    bulbRand[i * 2 + 1] = rand();
  });
  bulbs.frustumCulled = sockets.frustumCulled = false;
  group.add(bulbs, sockets);

  // 电线
  {
    const wirePts = bulbsPos.map((bp) => bp.clone().setY(bp.y + 0.046));
    const wire = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(wirePts), nb * 3, 0.0035, 4, false),
      new THREE.MeshStandardMaterial({ color: 0x0c2414, roughness: 0.8 })
    );
    wire.material.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, dressU);
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying float vAlong;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvAlong = position.y / 4.6;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vAlong; uniform float uDress;").replace("#include <clipping_planes_fragment>", "#include <clipping_planes_fragment>\nif (vAlong > uDress * 1.1) discard;");
    };
    group.add(wire);
  }

  // 光晕：加色混合的小光斑，深度以灯泡中心为准，所以会被前面的枝叶自然挡住
  const haloGeo = new THREE.BufferGeometry();
  const haloPos = new Float32Array(nb * 3), haloCol = new Float32Array(nb * 3);
  bulbsPos.forEach((bp, i) => haloPos.set([bp.x, bp.y, bp.z], i * 3));
  haloGeo.setAttribute("position", new THREE.BufferAttribute(haloPos, 3));
  haloGeo.setAttribute("color", new THREE.BufferAttribute(haloCol, 3));
  const haloU = { uScale: { value: 1 }, uSize: { value: 0.135 } };
  const halos = new THREE.Points(
    haloGeo,
    new THREE.ShaderMaterial({
      uniforms: haloU,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec3 color; varying vec3 vColor; uniform float uScale, uSize;
        void main() {
          vColor = color;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = uSize * uScale / -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = exp(-d * d * 4.5) - 0.0111;
          if (a <= 0.0) discard;
          gl_FragColor = vec4(vColor * a, 1.0);
        }`,
    })
  );
  halos.frustumCulled = false;
  halos.renderOrder = 5;
  group.add(halos);
  const setHaloScale = (w, h, pr) => { haloU.uScale.value = (h * pr * 0.5) / Math.tan((stage.camera.fov * Math.PI) / 360); };
  stage.onResize(setHaloScale);
  setHaloScale(window.innerWidth, window.innerHeight, stage.pixelRatio);

  // 真正照亮雪地、礼物、照片的几盏点光（不投影）
  const pool = new THREE.PointLight(0xffb866, 0, 9, 1.8);
  pool.position.set(0, 0.95, 0);
  const around = [0, 1, 2].map((i) => {
    const L = new THREE.PointLight(0xffb866, 0, 12, 1.7);
    polar(3.3, 2.5, 0.4 + (i * Math.PI * 2) / 3, L.position);
    return L;
  });
  group.add(pool, ...around);

  // ================================================================ 彩球
  const baubleGeo = new THREE.SphereGeometry(1, 30, 22);
  const glossy = new THREE.MeshPhysicalMaterial({ metalness: 0.9, roughness: 0.13, clearcoat: 0.7, clearcoatRoughness: 0.08, envMap: envTex });
  const satin = new THREE.MeshPhysicalMaterial({ metalness: 0.75, roughness: 0.42, envMap: envTex });
  const capMat = new THREE.MeshStandardMaterial({ color: 0xe0b354, metalness: 1, roughness: 0.3, envMap: envTex });
  reflective.push([glossy, 1.5], [satin, 1.3], [capMat, 1.2]);
  popIn(glossy); popIn(satin);
  const bCapMat = popIn(capMat.clone());
  reflective.push([bCapMat, 1.2]);

  const BAUBLE_COLORS = [0xb0101c, 0xb0101c, 0xd9a334, 0xd9a334, 0xdfe4ec, 0xf0cf9a, 0x8a0c18, 0xc4862a];
  const picked = [];
  {
    const cand = tree.tips.filter((tp) => tp.p.y < TREE.yTop - 0.35 && Math.hypot(tp.p.x, tp.p.z) > tree.hullRadius(tp.p.y) * 0.62);
    for (let i = cand.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [cand[i], cand[j]] = [cand[j], cand[i]]; }
    for (const tp of cand) {
      if (picked.length >= 96) break;
      const minD = lerp(0.4, 0.26, tp.t);
      if (picked.some((o) => o.p.distanceToSquared(tp.p) < minD * minD)) continue;
      picked.push(tp);
    }
  }
  const half = Math.ceil(picked.length * 0.62);
  const capGeo = (() => {
    // 球帽 + 挂环 + 一小段挂绳，单位是「球半径」
    const parts = [
      new THREE.CylinderGeometry(0.2, 0.24, 0.22, 12).translate(0, 1.06, 0),
      new THREE.TorusGeometry(0.1, 0.025, 6, 12).translate(0, 1.24, 0),
      new THREE.CylinderGeometry(0.012, 0.012, 0.5, 4).translate(0, 1.55, 0),
    ];
    return mergeSimple(parts);
  })();
  const baubles = []; // 每颗球的挂点、大小，敲它的时候要绕着挂点晃
  const makeBaubles = (list, mat) => {
    const mesh = new THREE.InstancedMesh(baubleGeo, mat, list.length);
    const caps = new THREE.InstancedMesh(capGeo, bCapMat, list.length);
    list.forEach((tp, i) => {
      const r = lerp(0.082, 0.05, tp.t) * R(0.82, 1.12);
      v.copy(tp.p);
      const rr = Math.hypot(v.x, v.z);
      v.x *= (rr - 0.03) / rr; v.z *= (rr - 0.03) / rr;
      v.y -= r * 1.55 + 0.015;
      q.setFromAxisAngle(UP, R(0, 6.28));
      m4.compose(v, q, s.setScalar(r));
      mesh.setMatrixAt(i, m4);
      caps.setMatrixAt(i, m4);
      baubles.push({ mesh, caps, i, r, pos: v.clone(), q: q.clone(), swing: 0, t: 0, dir: R(0, 6.28) });
      mesh.setColorAt(i, col.setHex(BAUBLE_COLORS[Math.floor(rand() * BAUBLE_COLORS.length)]));
    });
    mesh.castShadow = true;
    mesh.frustumCulled = caps.frustumCulled = false;
    group.add(mesh, caps);
    return mesh;
  };
  makeBaubles(picked.slice(0, half), glossy);
  makeBaubles(picked.slice(half), satin);

  // ================================================================ 金珠链：反方向盘绕，带一点垂坠
  {
    const pts = [];
    let y = tree.stats.yMin + 0.3, th = 1.3, arc = 0;
    const STEP = 0.032, PITCH = 0.6, SWAG = 0.55;
    while (y < TREE.yTop - 0.45) {
      const hr = tree.hullRadius(y);
      const sag = Math.pow(Math.sin(((arc % SWAG) / SWAG) * Math.PI), 2);
      pts.push(polar(hr * 0.9 + sag * 0.03, y - sag * 0.075, th));
      const dth = STEP / Math.max(hr, 0.2);
      th -= dth;
      arc += STEP;
      y += (PITCH * dth) / (Math.PI * 2);
    }
    const beadMat = popIn(new THREE.MeshStandardMaterial({ color: 0xe9bf5e, metalness: 1, roughness: 0.22, envMap: envTex }));
    reflective.push([beadMat, 1.4]);
    const beads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.0135, 8, 6), beadMat, pts.length);
    pts.forEach((bp, i) => beads.setMatrixAt(i, m4.makeTranslation(bp.x, bp.y, bp.z)));
    beads.frustumCulled = false;
    group.add(beads);
  }

  // ================================================================ 树顶星
  const star = new THREE.Group();
  star.position.set(0, TREE.H + 0.13, 0);
  const starMat = new THREE.MeshStandardMaterial({ color: 0xf3c35a, metalness: 1, roughness: 0.28, emissive: 0xffb84a, emissiveIntensity: 0, envMap: envTex });
  reflective.push([starMat, 1.6]);
  {
    const shape = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 0.078 : 0.185, a = (i / 10) * Math.PI * 2 + Math.PI / 2;
      shape[i ? "lineTo" : "moveTo"](Math.cos(a) * r, Math.sin(a) * r);
    }
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.034, bevelSize: 0.03, bevelSegments: 1 });
    geo.translate(0, 0, -0.006);
    const mesh = new THREE.Mesh(geo, starMat);
    mesh.castShadow = true;
    mesh.name = "star";
    const stem = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.16, 8), capMat);
    stem.position.y = -0.2;
    stem.rotation.x = Math.PI;
    star.add(mesh, stem);
    star.userData.pick = mesh;
  }
  const glowTex = radialTexture(128, [[0, "rgba(255,226,170,1)"], [0.18, "rgba(255,190,100,.55)"], [0.5, "rgba(255,150,60,.12)"], [1, "rgba(255,140,40,0)"]]);
  const starGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
  starGlow.scale.setScalar(0.7);
  const flareTex = (() => {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const g = c.getContext("2d");
    g.translate(128, 128);
    for (let k = 0; k < 2; k++) {
      const grad = g.createLinearGradient(-128, 0, 128, 0);
      grad.addColorStop(0, "rgba(255,220,160,0)");
      grad.addColorStop(0.5, "rgba(255,236,200,.95)");
      grad.addColorStop(1, "rgba(255,220,160,0)");
      g.fillStyle = grad;
      g.beginPath();
      g.ellipse(0, 0, 128, 2.6, 0, 0, Math.PI * 2);
      g.fill();
      g.rotate(Math.PI / 2);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const starFlare = new THREE.Sprite(new THREE.SpriteMaterial({ map: flareTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
  starFlare.scale.setScalar(1.15);
  const starLight = new THREE.PointLight(0xffc878, 0, 7, 1.8);
  starLight.position.set(0, 0.05, 0.25);
  star.add(starGlow, starFlare, starLight);
  group.add(star);

  // ================================================================ 树下的礼物
  const gifts = [];
  {
    const paper = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, metalness: 0.05 });
    const ribbon = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.32, metalness: 0.55, envMap: envTex, envMapIntensity: 1 });
    const defs = [
      // [半径, 角度, 宽, 高, 深, 纸色, 丝带色]
      [1.02, 0.55, 0.46, 0.3, 0.36, 0xa3141f, 0xe7bd5b],
      [0.98, 1.5, 0.3, 0.4, 0.3, 0xf1ead9, 0xa3141f],
      [1.12, 2.6, 0.5, 0.24, 0.4, 0x1f4b3a, 0xe7bd5b],
      [0.95, 3.7, 0.34, 0.34, 0.34, 0xd9a334, 0xf6f1e4],
      [1.05, 4.75, 0.42, 0.28, 0.3, 0x243a66, 0x9aa6b8],
      [1.34, 1.05, 0.26, 0.2, 0.22, 0xe9e2d0, 0x1f4b3a],
      [1.4, 5.5, 0.28, 0.24, 0.26, 0x8a0c18, 0xf6f1e4],
    ];
    for (const [r, a, w, h, d, pc, rc] of defs) {
      const g = new THREE.Group();
      const box = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, 0.012), paper(pc));
      const rm = ribbon(rc);
      const band1 = new THREE.Mesh(new THREE.BoxGeometry(w + 0.006, h + 0.006, d * 0.16), rm);
      const band2 = new THREE.Mesh(new THREE.BoxGeometry(w * 0.16, h + 0.006, d + 0.006), rm);
      const bow = new THREE.Group();
      for (const sg of [-1, 1]) {
        const loop = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.016, 8, 16), rm);
        loop.scale.set(1.15, 0.72, 1.6);
        loop.position.set(sg * 0.05, 0.03, 0);
        loop.rotation.set(0, 0, sg * 0.55);
        bow.add(loop);
      }
      const knot = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), rm);
      knot.position.y = 0.012;
      bow.add(knot);
      bow.position.y = h / 2;
      bow.scale.setScalar(Math.min(w, d) / 0.34);
      g.add(box, band1, band2, bow);
      polar(r, 0, a, g.position);
      g.position.y = groundHeight(g.position.x, g.position.z) + h / 2 - 0.015;
      g.rotation.y = a + R(-0.5, 0.5);
      g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      g.userData.y = g.position.y;
      gifts.push(g);
      group.add(g);
    }
  }

  // ================================================================ 把灯光「烘」进针叶：每根细枝记下附近灯泡的颜色
  const paletteColors = [];
  function bakeGlow() {
    const CELL = 0.5, RANGE = 0.48;
    const grid = new Map();
    const key = (x, y, z) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)},${Math.floor(z / CELL)}`;
    bulbsPos.forEach((bp, i) => {
      const k = key(bp.x, bp.y, bp.z);
      (grid.get(k) || grid.set(k, []).get(k)).push(i);
    });
    for (const mesh of tree.glowTargets) {
      const centers = mesh.userData.centers, attr = mesh.geometry.attributes.aGlow, arr = attr.array;
      for (let i = 0, n = centers.length / 3; i < n; i++) {
        const x = centers[i * 3], y = centers[i * 3 + 1], z = centers[i * 3 + 2];
        let r = 0, g = 0, b = 0, ws = 0, ord = 0;
        const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL), cz = Math.floor(z / CELL);
        for (let ix = -1; ix <= 1; ix++) for (let iy = -1; iy <= 1; iy++) for (let iz = -1; iz <= 1; iz++) {
          const list = grid.get(`${cx + ix},${cy + iy},${cz + iz}`);
          if (!list) continue;
          for (const bi of list) {
            const bp = bulbsPos[bi];
            const d2 = (bp.x - x) ** 2 + (bp.y - y) ** 2 + (bp.z - z) ** 2;
            if (d2 > RANGE * RANGE) continue;
            const w = 1 / (1 + d2 / 0.0085) * (1 - d2 / (RANGE * RANGE));
            const c = paletteColors[bi];
            r += c.r * w; g += c.g * w; b += c.b * w; ws += w; ord += (bi / (nb - 1)) * w;
          }
        }
        arr[i * 4] = r; arr[i * 4 + 1] = g; arr[i * 4 + 2] = b;
        arr[i * 4 + 3] = ws > 0 ? ord / ws : y / TREE.H;
      }
      attr.needsUpdate = true;
    }
  }

  // ================================================================ 状态与每帧更新
  const state = { on: false, level: 0, palette: "warm", mode: "music", brightness: 0.8, dress: 1, starK: 1, music: false };
  const pulses = []; // 正在回响的音符：{ y, a }
  const avg = new THREE.Color();

  function setPalette(name) {
    state.palette = PALETTES[name] ? name : "warm";
    const list = PALETTES[state.palette].colors.map((h) => new THREE.Color(h));
    avg.setRGB(0, 0, 0);
    for (let i = 0; i < nb; i++) { paletteColors[i] = list[i % list.length]; avg.add(paletteColors[i]); }
    avg.multiplyScalar(1 / nb);
    for (const L of [pool, ...around]) L.color.copy(avg).lerp(new THREE.Color(0xffe2b8), 0.25);
    bakeGlow();
  }
  setPalette(state.palette);

  state.starBoost = 0;
  const swingQ = new THREE.Quaternion(), swingAxis = new THREE.Vector3();
  const MODE_GAIN = { music: 0.74, steady: 1, breathe: 0.82, twinkle: 0.8, chase: 0.62 };
  function update(elapsed, dt) {
    state.level = clamp(state.level + (state.on ? dt / 2.0 : -dt / 0.7), 0, 1);
    const lv = state.level, B = lerp(0.35, 1.25, state.brightness);
    const colors = bulbs.instanceColor.array;
    const nP = PALETTES[state.palette].colors.length;
    dressU.uDress.value = state.dress;
    gifts.forEach((g, i) => { const k = backOut(clamp((state.dress - 0.02 - i * 0.06) / 0.2, 0, 1)); g.visible = k > 0.001; g.scale.setScalar(Math.max(k, 0.001)); g.position.y = g.userData.y; });
    for (let i = pulses.length - 1; i >= 0; i--) { pulses[i].a *= Math.exp(-dt * 3.1); if (pulses[i].a < 0.02) pulses.splice(i, 1); }
    const byMusic = state.mode === "music" && state.music;
    for (let i = 0; i < 4; i++) { const p = byMusic ? pulses[pulses.length - 1 - i] : null; tree.uniforms.uPulse.value[i].set(p ? p.y : 0, p ? p.a * 1.5 : 0); }
    for (let i = 0; i < nb; i++) {
      const wipe = clamp((lv * 1.25 - i / (nb - 1)) * 6, 0, 1); // 自下而上依次点亮
      let m = 1;
      const r1 = bulbRand[i * 2], r2 = bulbRand[i * 2 + 1];
      if (state.mode === "breathe") m = 0.5 + 0.5 * Math.sin(elapsed * 1.5 + ((i % nP) / nP) * Math.PI * 2);
      else if (byMusic) {
        // 随乐：平时像余烬一样微微起伏，音符落在哪个高度，哪一圈就亮起来
        m = 0.58 + 0.14 * Math.sin(elapsed * (0.6 + r1) + r2 * 40);
        const by = bulbsPos[i].y;
        for (let n = 0; n < pulses.length; n++) { const dy = (by - pulses[n].y) * 3.4, w = dy * dy; if (w < 6) m += Math.exp(-w) * pulses[n].a * 1.25; }
      } else if (state.mode === "twinkle" || state.mode === "music") {
        const w = Math.sin(elapsed * (0.8 + r1 * 2.2) + r2 * 40);
        m = 0.55 + 0.45 * w * Math.abs(w) + (Math.sin(elapsed * 7 * (0.5 + r2) + r1 * 90) > 0.985 ? 0.6 : 0);
      } else if (state.mode === "chase") {
        const f = (i / 14 - elapsed * 0.55) % 1;
        m = 0.12 + 0.88 * Math.pow(f < 0 ? f + 1 : f, 2.2);
      }
      m = lerp(0.18, 1, clamp(m, 0, 1.9));
      const k = wipe * m * B;
      const c = paletteColors[i];
      const lit = 0.16 + k * 1.75; // 没亮的时候是一颗有色玻璃泡
      colors[i * 3] = c.r * lit; colors[i * 3 + 1] = c.g * lit; colors[i * 3 + 2] = c.b * lit;
      const hk = k * 0.3;
      haloCol[i * 3] = c.r * hk; haloCol[i * 3 + 1] = c.g * hk; haloCol[i * 3 + 2] = c.b * hk;
    }
    bulbs.instanceColor.needsUpdate = true;
    haloGeo.attributes.color.needsUpdate = true;

    const gain = lv * B * MODE_GAIN[state.mode];
    tree.uniforms.uWipe.value = lv;
    tree.uniforms.uGlowK.value = B * MODE_GAIN[state.mode] * 0.7;
    pool.intensity = gain * 2.2;
    for (const L of around) L.intensity = gain * 1.9;

    // 星星最后亮，带一下闪
    const sk = smoothstep(0.82, 1.0, lv);
    const flash = sk > 0 && sk < 1 ? Math.sin(sk * Math.PI) * 0.8 : 0;
    const pulse = 1 + 0.08 * Math.sin(elapsed * 2.1);
    starMat.emissiveIntensity = sk * 0.62 * pulse * lerp(0.6, 1.1, state.brightness) + flash * 1.0 + state.starBoost * 2.4;
    starGlow.material.opacity = sk * 0.13 * pulse + flash * 0.3 + state.starBoost * 0.8;
    star.scale.setScalar(Math.max(0.001, state.starK));
    starFlare.material.opacity = sk * (0.22 + 0.1 * Math.sin(elapsed * 1.3)) + flash * 0.6 + state.starBoost * 0.7;
    starFlare.material.rotation = elapsed * 0.12;
    starLight.intensity = sk * 1.4;
    // 星星始终把正面转向镜头（只绕竖轴转），从哪个方向看都是完整的五角星
    star.rotation.y = Math.atan2(stage.camera.position.x, stage.camera.position.z);

    // 被敲到的彩球绕着挂点晃
    for (const b of baubles) {
      if (b.swing < 0.003) continue;
      b.t += dt; b.swing *= Math.exp(-dt * 1.5);
      const ang = Math.sin(b.t * 8.5) * b.swing;
      swingQ.setFromAxisAngle(swingAxis.set(Math.cos(b.dir), 0, Math.sin(b.dir)), ang);
      v.set(0, -b.r * 1.7, 0).applyQuaternion(swingQ).add(b.pos); v.y += b.r * 1.7;
      m4.compose(v, q.copy(swingQ).multiply(b.q), s.setScalar(b.r));
      b.mesh.setMatrixAt(b.i, m4); b.caps.setMatrixAt(b.i, m4);
      b.mesh.instanceMatrix.needsUpdate = b.caps.instanceMatrix.needsUpdate = true;
    }

    const envI = stage.env.envIntensity;
    for (const [mat, mul] of reflective) mat.envMapIntensity = (envI + 0.1 + gain * 0.45) * mul;
  }

  /** 音符落到树上：y 是高度，a 是力度。 */
  function pulse(y, a) {
    pulses.push({ y, a });
    if (pulses.length > 9) pulses.shift();
  }
  /** 射线碰到的那颗彩球（只算朝着镜头这一面的）。 */
  function pickBauble(ray) {
    let best = null, bd = 1e9;
    for (const b of baubles) {
      const d = ray.ray.distanceSqToPoint(b.pos), along = v.subVectors(b.pos, ray.ray.origin).dot(ray.ray.direction);
      const rr = b.r * 1.35 + along * 0.0022; // 离得远就放宽一点，好点
      if (d < rr * rr && along < bd) { bd = along; best = b; }
    }
    if (!best) return null;
    const center = Math.hypot(ray.ray.origin.x, ray.ray.origin.z);
    return bd < center + 0.25 ? best : null;
  }
  function ring(b, amt = 0.55) { b.swing = Math.min(0.9, b.swing + amt); if (b.swing <= amt) b.t = 0; }
  function shakeAll() { for (const b of baubles) { b.dir = Math.random() * 6.28; ring(b, 0.25 + Math.random() * 0.4); } }

  return {
    group, star, state, update, setPalette, pulse, pickBauble, ring, shakeAll, baubles, STAR_HOME: star.position.clone(),
    stats: { bulbs: nb, baubles: picked.length },
  };
}

/** 把几个带索引的几何体并成一个（只保留 position / normal）。 */
function mergeSimple(parts) {
  const pos = [], nor = [], idx = [];
  let base = 0;
  for (const p of parts) {
    pos.push(...p.attributes.position.array);
    nor.push(...p.attributes.normal.array);
    for (let i = 0; i < p.index.count; i++) idx.push(p.index.getX(i) + base);
    base += p.attributes.position.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}
