import * as THREE from "three";
import { clamp, lerp, mulberry32, HOME_ANG } from "./util.js";
import { INTRO_BAR, INTRO_BARS } from "./audio.js";
import { groundHeight } from "./stage.js";

/* 拆礼物：雪地里一个盒子 → 丝带松开 → 树从里面长出来 → 星星落到树顶 → 村子亮灯 → 镜头退出水晶球。
 * 几乎所有画面都是时间 t 的函数，时间跟着音乐走，所以每个动作都落在拍子上。 */

export const T_LID = INTRO_BAR * 2; // 第三小节：盒盖飞起
export const T_STAR = INTRO_BAR * INTRO_BARS; // 开场曲最后一拍：星星落定，《平安夜》开始
export const T_OUT = T_STAR + 13.2; // 开始往后退
const T_REST = T_OUT + 6.4; // 镜头停稳
export const T_END = T_REST + 1.9;

const span = (t, a, b) => clamp((t - a) / (b - a), 0, 1);
const ease = (x) => x * x * (3 - 2 * x);

export function createRitual({ stage, tree, decor, village, flurry, gift }) {
  const group = new THREE.Group();
  stage.world.add(group);
  const rand = mulberry32(5);

  // ================================================================ 礼盒
  const S = 1.18, H = 0.92, y0 = groundHeight(0, 0) - 0.05;
  const boxG = new THREE.Group();
  boxG.position.y = y0;
  boxG.rotation.y = HOME_ANG - 0.42;
  group.add(boxG);
  const paper = new THREE.MeshStandardMaterial({ map: paperTexture(), roughness: 0.5, metalness: 0.08, envMap: stage.envTex, envMapIntensity: 0.35 });
  const inner = new THREE.MeshStandardMaterial({ color: 0xd9a650, emissive: 0xffa940, emissiveIntensity: 0, roughness: 0.6, side: THREE.DoubleSide });
  const gold = new THREE.MeshStandardMaterial({ color: 0xe6b552, roughness: 0.3, metalness: 0.85, envMap: stage.envTex, envMapIntensity: 0.9 });
  const snowM = new THREE.MeshStandardMaterial({ color: 0xeaf0fc, roughness: 0.95 });
  const walls = [];
  for (let i = 0; i < 4; i++) {
    const hinge = new THREE.Group(), turn = new THREE.Group();
    turn.rotation.y = (i * Math.PI) / 2;
    hinge.position.z = S / 2;
    const w = new THREE.Mesh(new THREE.BoxGeometry(S, H, 0.03), [paper, paper, paper, paper, paper, inner]);
    w.position.y = H / 2;
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.16, H + 0.004, 0.012).translate(0, H / 2, 0), gold);
    band.position.z = 0.021;
    hinge.add(w, band);
    turn.add(hinge);
    boxG.add(turn);
    walls.push({ hinge, band });
  }
  const floor = new THREE.Mesh(new THREE.BoxGeometry(S, 0.02, S), inner);
  floor.position.y = 0.01;
  boxG.add(floor);

  const lid = new THREE.Group();
  const lidBox = new THREE.Mesh(new THREE.BoxGeometry(S + 0.1, 0.2, S + 0.1), paper);
  lidBox.position.y = 0.1;
  const lb1 = new THREE.Mesh(new THREE.BoxGeometry(S + 0.115, 0.212, 0.16), gold), lb2 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.212, S + 0.115), gold);
  lb1.position.y = lb2.position.y = 0.101;
  lid.add(lidBox, lb1, lb2);
  lid.position.y = H - 0.06;
  // 盒盖上落的一层雪：四个角堆得高一点
  for (const [x, z, r] of [[-0.36, -0.36, 0.24], [0.38, -0.34, 0.2], [-0.38, 0.36, 0.17], [0.35, 0.37, 0.22]]) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 12), snowM);
    b.scale.set(1.15, 0.26, 1.1); b.position.set(x, 0.2, z);
    lid.add(b);
  }
  // 蝴蝶结：四个圈 + 两条飘带
  const bow = new THREE.Group();
  bow.position.y = 0.21;
  const loopCurve = new THREE.CatmullRomCurve3([[0, 0, 0], [0.16, 0.17, 0], [0.38, 0.23, 0], [0.45, 0.1, 0], [0.3, 0.02, 0], [0, 0, 0]].map((p) => new THREE.Vector3(...p)));
  const loopGeo = ribbonGeometry(loopCurve, 0.15, 40);
  for (let i = 0; i < 4; i++) {
    const l = new THREE.Mesh(loopGeo, gold);
    l.rotation.y = (i * Math.PI) / 2 + Math.PI / 4; l.scale.setScalar(i % 2 ? 0.86 : 1);
    bow.add(l);
  }
  for (const [a, k] of [[0.35, 1], [2.5, 0.85], [4.2, 0.95]]) {
    const tail = new THREE.Mesh(ribbonGeometry(new THREE.CatmullRomCurve3([[0, 0.02, 0], [0.2, 0.05, 0], [0.4, 0.015, 0.04], [0.56, 0.05, 0.02], [0.68, 0.0, -0.02]].map((p) => new THREE.Vector3(...p))), 0.12, 30), gold);
    tail.rotation.y = a; tail.scale.setScalar(k);
    bow.add(tail);
  }
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 12), gold);
  knot.scale.set(1.2, 0.8, 1.2); knot.position.y = 0.05;
  bow.add(knot);
  lid.add(bow);
  boxG.add(lid);
  // 吊牌
  const tagCanvas = document.createElement("canvas");
  tagCanvas.width = 512; tagCanvas.height = 300;
  const tagTex = new THREE.CanvasTexture(tagCanvas);
  tagTex.colorSpace = THREE.SRGBColorSpace; tagTex.anisotropy = 8;
  const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.27), new THREE.MeshStandardMaterial({ map: tagTex, roughness: 0.8, side: THREE.DoubleSide, transparent: true, alphaTest: 0.4 }));
  tag.position.set(0.31, H * 0.56, 0.042); tag.rotation.z = -0.13;
  const tagString = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.36, 5), gold);
  tagString.position.set(0.12, H * 0.8, 0.036); tagString.rotation.z = 0.62;
  walls[0].hinge.add(tag, tagString);
  setName(gift?.to || "你");

  boxG.traverse((o) => { if (o.isMesh && o !== tag) { o.castShadow = true; o.receiveShadow = true; } });

  // 把盒子照亮的一小盏暖光；开盒以后变成从里往外涌的金光
  const key = new THREE.PointLight(0xffc68a, 0, 7, 1.7);
  key.position.set(1.5, 2.3, 2.7);
  const core = new THREE.PointLight(0xffb040, 0, 14, 1.5);
  core.position.set(0, 0.8, 0);
  group.add(key, core);

  // ================================================================ 光柱
  const beamU = { uA: { value: 0 }, uTime: { value: 0 } };
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(1.55, 0.5, 7.5, 48, 1, true).translate(0, 3.75, 0),
    new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: beamU,
      vertexShader: "varying vec2 vUv; varying vec3 vN, vV; void main() { vUv = uv; vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }",
      fragmentShader: /* glsl */ `
        varying vec2 vUv; varying vec3 vN, vV; uniform float uA, uTime;
        void main() {
          float edge = pow(abs(dot(normalize(vN), normalize(vV))), 2.2);
          float streak = 0.65 + 0.35 * sin(vUv.x * 60.0 + sin(vUv.x * 23.0 + uTime) * 2.0 + uTime * 0.8);
          float fall = pow(1.0 - vUv.y, 1.7);
          gl_FragColor = vec4(vec3(1.0, 0.68, 0.30) * edge * streak * fall * uA * 0.42, 1.0);
        }`,
    })
  );
  beam.position.y = y0 + 0.1;
  beam.renderOrder = 6;
  group.add(beam);

  // ================================================================ 金粉：先喷出来，再盘旋着描出一棵树的形状
  const N = 7500, aS = new Float32Array(N * 4);
  for (let i = 0; i < N * 4; i++) aS[i] = rand();
  const pg = new THREE.BufferGeometry();
  pg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  pg.setAttribute("aS", new THREE.BufferAttribute(aS, 4));
  const pU = { uT: { value: -1 }, uScale: { value: 1 }, uY: { value: y0 + 0.4 }, uLid: { value: T_LID } };
  const swirl = new THREE.Points(pg, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: pU,
    vertexShader: /* glsl */ `
      attribute vec4 aS; uniform float uT, uScale, uY, uLid; varying vec3 vC; varying float vA;
      void main() {
        vec3 p; float a = 0.0, size;
        if (aS.w > 0.86) {
          // 开盖那一下喷出来的
          float t = uT - uLid - aS.x * 0.45, life = 1.6 + aS.y * 1.8;
          float ang = aS.z * 6.2831, v = 1.1 + aS.y * 2.4;
          p = vec3(sin(ang) * v * 0.55, 1.2 + 6.4 * pow(fract(aS.y * 43.0), 0.7), cos(ang) * v * 0.55) * (1.0 - exp(-max(t, 0.0) * 1.3)) / 1.3;
          p.y += uY - 0.55 * t * t;
          a = step(0.0, t) * (1.0 - smoothstep(0.4, 1.0, t / life));
          size = 0.05 + 0.05 * aS.z;
        } else {
          float tb = uLid + 0.15 + aS.x * 7.4, life = 3.0 + aS.y * 1.6, age = (uT - tb) / life;
          float h = pow(clamp(age, 0.0, 1.0), 0.85) * (0.55 + 0.45 * smoothstep(0.0, 0.7, aS.x));
          float y = mix(0.25, 5.0, h);
          float R = 1.85 * (1.0 - y / 5.15) + 0.06;
          float arm = floor(aS.z * 3.0) * 2.0944;
          float ang = arm + age * 7.5 + uT * 0.35 + (aS.w - 0.43) * 1.3;
          float out1 = smoothstep(0.0, 0.22, age);
          float r = R * out1 * (0.96 + 0.34 * (fract(aS.z * 57.0) - 0.4));
          p = vec3(sin(ang) * r, y + uY - 0.4 + (fract(aS.y * 91.0) - 0.5) * 0.2, cos(ang) * r);
          a = smoothstep(0.0, 0.06, age) * (1.0 - smoothstep(0.62, 1.0, age));
          size = 0.028 + 0.06 * pow(fract(aS.y * 37.0), 3.0);
        }
        a *= 0.45 + 0.55 * sin(uT * (6.0 + aS.x * 9.0) + aS.y * 60.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp(size * uScale / -mv.z, 1.2, 60.0);
        gl_Position = a <= 0.003 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
        vA = a;
        vC = mix(vec3(1.0, 0.58, 0.20), vec3(1.0, 0.90, 0.66), fract(aS.z * 13.0));
      }`,
    fragmentShader: "varying vec3 vC; varying float vA; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vC * (exp(-d * d * 7.0) * 1.9) * vA, 1.0); }",
  }));
  swirl.frustumCulled = false; swirl.renderOrder = 7;
  group.add(swirl);
  const setScale = (w, h, pr) => { pU.uScale.value = (h * pr * 0.5) / Math.tan((stage.camera.fov * Math.PI) / 360); };
  stage.onResize(setScale);
  setScale(window.innerWidth, window.innerHeight, stage.pixelRatio);

  // ================================================================ 镜头路线
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  function route() {
    const k = stage.homeDistance() / 12.3, near = Math.max(1, Math.min(k, 1.5));
    return [
      // [时刻, 看向的点, 方位, 俯仰, 距离]
      [-1, V(0, 0.62, 0), HOME_ANG - 0.1, 1.36, 5.0 * near],
      [0.8, V(0, 0.62, 0), HOME_ANG - 0.1, 1.37, 4.75 * near],
      [T_LID, V(0, 0.7, 0), HOME_ANG - 0.05, 1.39, 4.35 * near],
      [T_LID + 1.3, V(0, 1.05, 0), HOME_ANG + 0.1, 1.45, 5.2 * near],
      [6.6, V(0, 1.95, 0), HOME_ANG + 0.62, 1.5, 8.0 * k],
      [10.4, V(0, 2.65, 0), HOME_ANG + 0.5, 1.5, 11.0 * k],
      [T_STAR, V(0, 2.85, 0), HOME_ANG + 0.22, 1.49, 11.9 * k],
      [T_STAR + 3.6, V(0, 2.75, 0), HOME_ANG, 1.485, 12.2 * k],
      [T_STAR + 8.2, V(0, 1.35, 0), HOME_ANG - 0.62, 1.47, 8.1 * k],
      [T_OUT, V(0, 1.7, 0), HOME_ANG - 0.5, 1.46, 9.0 * k],
      [T_REST, stage.OUT_TARGET.clone(), HOME_ANG, 1.35, stage.outDistance()],
    ];
  }
  let keys = route();
  stage.onResize(() => { keys = route(); });
  const tgt = new THREE.Vector3(), dir = new THREE.Vector3();
  /** 三次埃尔米特插值：每个路标之间速度连续，镜头不会一顿一顿的。 */
  function hermite(f, t) {
    let i = 0;
    while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
    const K = (n) => keys[clamp(n, 0, keys.length - 1)];
    const a = K(i), b = K(i + 1), h = b[0] - a[0], u = clamp((t - a[0]) / h, 0, 1);
    const slope = (n) => (n <= 0 || n >= keys.length - 1 ? 0 : (f(K(n + 1)) - f(K(n - 1))) / (K(n + 1)[0] - K(n - 1)[0]));
    const m0 = slope(i) * h, m1 = slope(i + 1) * h, u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * f(a) + (u3 - 2 * u2 + u) * m0 + (3 * u2 - 2 * u3) * f(b) + (u3 - u2) * m1;
  }
  function camera(t, swayX = 0, swayY = 0) {
    tgt.set(hermite((k) => k[1].x, t), hermite((k) => k[1].y, t), hermite((k) => k[1].z, t));
    dir.setFromSphericalCoords(1, Math.min(hermite((k) => k[3], t) - swayY * 0.05, 1.525), hermite((k) => k[2], t) - swayX * 0.13);
    stage.setPose(tgt, dir, Math.exp(hermite((k) => Math.log(k[4]), t)));
  }

  // ================================================================ 时间线
  /** 世界此刻该是什么样：主循环拿去喂给树、装饰、村子和天空。 */
  const out = { dim: 1, aurora: 0, lit: 0, grow: 0, dress: 0, starK: 0, lights: false, wave: 0 };
  let shadowStep = 0, starred = false, lidded = false;
  const starPos = new THREE.Vector3(), prevStar = new THREE.Vector3();

  function apply(t, elapsed) {
    beamU.uTime.value = elapsed;
    pU.uT.value = t;
    swirl.visible = t > T_LID - 0.1 && t < 16;

    // 还没拆的时候：偶尔忍不住跳一下，缝里漏一点光
    const idle = t < 0;
    const hopT = elapsed % 4.2, hop = idle && hopT < 0.55 ? Math.sin((hopT / 0.55) * Math.PI) : 0;
    const rattle = idle ? (hopT < 0.9 ? 0.35 * (1 - hopT / 0.9) : 0) : ease(span(t, 0.2, T_LID)) * (t < T_LID ? 1 : 0);
    boxG.position.set(0, y0 + hop * 0.05 + Math.abs(Math.sin(t * 24)) * 0.035 * (idle ? 0 : rattle), 0);
    boxG.rotation.z = Math.sin(elapsed * 38) * 0.022 * rattle;
    boxG.rotation.x = Math.cos(elapsed * 33) * 0.016 * rattle;

    // 丝带松开
    const un = ease(span(t, 0.05, 1.25));
    bow.children.forEach((l, i) => { const k = 1 - ease(clamp(un * 1.5 - i * 0.07, 0, 1)); l.scale.setScalar(Math.max(0.001, k * (l === knot ? 1 : i % 2 ? 0.86 : 1))); });
    bow.rotation.y = un * 2.4; bow.position.y = 0.21 + un * 0.12;
    const slide = ease(span(t, 0.6, 1.7));
    lb1.scale.x = Math.max(0.001, 1 - slide); lb2.scale.z = Math.max(0.001, 1 - slide);
    lb1.visible = lb2.visible = slide < 0.999;
    for (const w of walls) { w.band.scale.y = Math.max(0.001, 1 - ease(span(t, 0.9, 2.0))); w.band.visible = t < 2.0; }

    // 盒盖飞走
    const lt = Math.max(0, t - T_LID);
    lid.position.set(-lt * 1.05, H - 0.06 + lt * 4.6 - lt * lt * 2.35, -lt * 1.5);
    lid.rotation.set(-lt * 2.1, lt * 0.8, lt * 1.5);
    lid.scale.setScalar(Math.max(0.001, 1 - ease(span(lt, 1.1, 1.9))));
    lid.visible = lt < 1.9;
    // 四壁倒下
    walls.forEach((w, i) => {
      const f = clamp((t - T_LID - 0.12 - i * 0.05) / 0.75, 0, 1), b = f * f;
      w.hinge.rotation.x = b * 1.5;
    });
    const sink = ease(span(t, 5.2, 7.2));
    boxG.scale.setScalar(Math.max(0.001, 1 - sink));
    boxG.visible = sink < 0.999;

    const glow = ease(span(t, T_LID - 0.9, T_LID + 0.3)) * (1 - ease(span(t, 6, 12)));
    inner.emissiveIntensity = glow * 0.75;
    core.intensity = (idle ? 0.25 + hop * 0.6 : 0) + glow * 6.5;
    beamU.uA.value = ease(span(t, T_LID, T_LID + 0.5)) * (1 - ease(span(t, 6.0, 11)));
    beam.visible = beamU.uA.value > 0.002;
    key.intensity = 7.5 * (1 - ease(span(t, T_LID + 1, 8)));

    out.dim = 1 - ease(span(t, T_LID, T_STAR + 1));
    const g = span(t, T_LID + 0.5, 10.6);
    out.grow = lerp(g, ease(g), 0.55);
    out.dress = span(t, 7.9, 12.2);
    out.starK = t < 10.6 ? 0 : 1;
    out.lights = t >= T_STAR;
    out.aurora = ease(span(t, T_STAR + 0.4, T_STAR + 5.5));
    out.lit = span(t, T_STAR + 0.7, T_STAR + 6.5);

    // 星星从天上落下来
    const f = span(t, 10.7, T_STAR), home = decor.STAR_HOME;
    if (f < 1) {
      const e = 1 - Math.pow(1 - f, 1.7), a = HOME_ANG + 0.35 + (1 - e) * 2.6, r = (1 - e) * 5.6;
      starPos.set(home.x + Math.sin(a) * r, home.y + (1 - e) * 3.1 + Math.sin(f * Math.PI) * 0.25, home.z + Math.cos(a) * r);
      decor.star.position.copy(starPos);
      decor.state.starBoost = f > 0 ? 0.55 + 0.45 * f : 0;
    } else {
      decor.star.position.copy(home);
      decor.state.starBoost = Math.max(0, 1 - (t - T_STAR) / 1.2);
    }
    const wv = t - T_STAR;
    stage.groundU.uWave.value.set(wv * 6.5, wv > 0 ? Math.exp(-wv * 0.8) * 1.5 : 0);
    stage.grade.uniforms.uFlash.value = wv > 0 ? Math.exp(-wv * 3.2) * 0.75 : 0;

    // 影子：盒子在时烘盒子的，树长好了换成树的。中间那段把影子淡掉，免得树还没长出来影子先到
    const sh = stage.moon.shadow;
    if (t < 4.6) { sh.intensity = 1 - ease(span(t, 3, 4.6)); if (shadowStep !== 1) { shadowStep = 1; bakeShadow(false); } }
    else if (t < 8) sh.intensity = 0;
    else { sh.intensity = ease(span(t, 9.5, 12.5)); if (shadowStep !== 2) { shadowStep = 2; bakeShadow(true); } }
  }
  let wantTree = null;
  function bakeShadow(withTree) { wantTree = withTree; stage.refreshShadow(); }
  /** 烘影子的那一帧，决定树在不在场。 */
  function beforeRender() {
    if (wantTree === null) return;
    // 树此刻可能只长了一半，但影子贴图里不看生长进度，所以要么全有要么全无
    for (const m of [...tree.twigMeshes, ...tree.group.children, ...decor.group.children]) if (m.isMesh) { m.userData.cast ??= m.castShadow; m.castShadow = m.userData.cast && wantTree; }
    boxG.traverse((o) => { if (o.isMesh && o !== tag) o.castShadow = !wantTree; });
    wantTree = null;
  }

  /** 每帧调用一次：触发一次性的东西（声音、火花）。 */
  function events(t) {
    if (!lidded && t >= T_LID) { lidded = true; flurry.burst(0, y0 + H, 0, 160, 3.2, 1.3); }
    if (t > 10.7 && t < T_STAR) { const p = decor.star.position; if (p.distanceToSquared(prevStar) > 0.0004) { flurry.burst(p.x, p.y, p.z, 7, 0.35, 0.9); prevStar.copy(p); } }
    if (!starred && t >= T_STAR) { starred = true; const p = decor.STAR_HOME; flurry.burst(p.x, p.y, p.z, 260, 3.4, 1.7); decor.shakeAll(); }
  }

  function reset() { shadowStep = 0; starred = false; lidded = false; group.visible = true; keys = route(); }
  /** 直接到结局：礼物已经拆过了。 */
  function finish() {
    apply(200, 0);
    group.visible = false;
    stage.grade.uniforms.uFlash.value = 0;
    stage.groundU.uWave.value.set(0, 0);
    stage.moon.shadow.intensity = 1;
    decor.state.starBoost = 0;
  }

  function setName(name) {
    const g = tagCanvas.getContext("2d"), w = 512, h = 300;
    g.clearRect(0, 0, w, h);
    g.fillStyle = "#f3ead6";
    g.beginPath(); g.moveTo(70, 8); g.lineTo(w - 8, 8); g.lineTo(w - 8, h - 8); g.lineTo(70, h - 8); g.lineTo(8, h - 80); g.lineTo(8, 80); g.closePath(); g.fill();
    g.strokeStyle = "#b98a3a"; g.lineWidth = 5; g.stroke();
    g.fillStyle = "#3a2a1a"; g.beginPath(); g.arc(46, h / 2, 13, 0, 7); g.fill();
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillStyle = "#8c6a3a"; g.font = 'italic 38px "Palatino Linotype",Georgia,serif'; g.fillText("送给", w / 2 + 28, 82);
    g.fillStyle = "#7c1219";
    let size = 120;
    do { g.font = `600 ${size}px "KaiTi","STKaiti","Kaiti SC","楷体",serif`; size -= 6; } while (g.measureText(name).width > w - 130 && size > 30);
    g.fillText(name, w / 2 + 28, 184);
    tagTex.needsUpdate = true;
  }

  const pickBox = (ray) => ray.intersectObject(boxG, true).length > 0;
  return { group, out, apply, camera, events, reset, finish, beforeRender, setName, pickBox };
}

/** 沿曲线扫出来的一条扁丝带。 */
function ribbonGeometry(curve, width, seg) {
  const pos = [], idx = [];
  for (let i = 0; i <= seg; i++) {
    const p = curve.getPoint(i / seg), pinch = width * (0.35 + 0.65 * Math.sin((i / seg) * Math.PI));
    pos.push(p.x, p.y, p.z - pinch / 2, p.x, p.y + 0.012, p.z, p.x, p.y, p.z + pinch / 2);
    if (i < seg) { const a = i * 3; idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5); }
  }
  const n = pos.length / 3;
  // 正反两面各一份，法线才都是对的
  const back = [];
  for (let i = 0; i < idx.length; i += 3) back.push(idx[i + 1] + n, idx[i] + n, idx[i + 2] + n);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([...pos, ...pos], 3));
  g.setIndex([...idx, ...back]);
  g.computeVertexNormals();
  return g;
}

/** 深红底、金色小雪花的包装纸。 */
function paperTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d"), rand = mulberry32(9);
  g.fillStyle = "#8f131c"; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 6000; i++) { g.fillStyle = `rgba(${rand() > 0.5 ? "255,150,140" : "40,0,4"},${rand() * 0.06})`; g.fillRect(rand() * 512, rand() * 512, 2, 2); }
  const flake = (x, y, r) => {
    g.save(); g.translate(x, y); g.rotate(rand()); g.strokeStyle = "rgba(236,190,98,.88)"; g.lineWidth = 2.6; g.lineCap = "round";
    for (let i = 0; i < 6; i++) {
      g.rotate(Math.PI / 3); g.beginPath(); g.moveTo(0, 0); g.lineTo(0, r);
      for (const f of [0.5, 0.76]) { g.moveTo(0, r * f); g.lineTo(r * 0.2, r * (f + 0.18)); g.moveTo(0, r * f); g.lineTo(-r * 0.2, r * (f + 0.18)); }
      g.stroke();
    }
    g.restore();
  };
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    flake(64 + x * 128 + (y % 2 ? 32 : -32), 64 + y * 128, 30);
    g.fillStyle = "rgba(236,190,98,.8)"; g.beginPath(); g.arc(128 + x * 128 + (y % 2 ? 32 : -32), 64 + y * 128, 3.6, 0, 7); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
