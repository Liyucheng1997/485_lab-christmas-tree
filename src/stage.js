import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { clamp, lerp, smoothstep, makeNoise2D, mulberry32, easeInOut } from "./util.js";

const UP = new THREE.Vector3(0, 1, 0);
const MOON_DIR = new THREE.Vector3(-0.5, 0.52, -0.72).normalize();

/* 天色两端：0 = 蓝调黄昏，1 = 深夜。下雪时再往「阴天」方向混。 */
const SKY = {
  dusk: { top: 0x16244d, mid: 0x3a4a86, horizon: 0xd08f7c, hemiSky: 0x7f93d8, hemiGround: 0x4a4458, hemi: 0.85, moon: 0.55, env: 0.22 },
  night: { top: 0x03050d, mid: 0x091127, horizon: 0x16203c, hemiSky: 0x33488c, hemiGround: 0x10162a, hemi: 0.3, moon: 1.25, env: 0.06 },
  overcastDusk: 0x5d6380,
  overcastNight: 0x1a2034,
};

const noise = makeNoise2D(7);

/** 雪地高度：树下一个小雪堆，越远起伏越大。 */
export function groundHeight(x, z) {
  const r = Math.hypot(x, z);
  const dunes = (noise(x * 0.09 + 31, z * 0.09 + 17, 4) - 0.5) * 2;
  const fine = (noise(x * 0.7, z * 0.7, 3) - 0.5) * 0.06;
  const far = smoothstep(2.5, 22, r);
  return 0.11 * Math.exp(-(r * r) / 1.3) + dunes * (0.05 + far * 1.5) * smoothstep(1.2, 5, r) + fine * smoothstep(0.8, 3, r);
}

export function createStage(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  let pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false; // 月光下的树影只烘一次，挂/摘照片后再刷新

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, window.innerWidth / window.innerHeight, 0.1, 600);

  // 环境反射：彩球、金珠、星星全靠它才有金属感
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  pmrem.dispose();

  scene.fog = new THREE.FogExp2(0x1a2644, 0.02);

  // ---------------------------------------------------------------- 天空
  const skyUniforms = {
    uTop: { value: new THREE.Color() },
    uMid: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uStars: { value: 1 },
    uMoon: { value: 1 },
    uMoonDir: { value: MOON_DIR },
    uTime: { value: 0 },
  };
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(400, 48, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: skyUniforms,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        uniform vec3 uTop, uMid, uHorizon, uMoonDir;
        uniform float uStars, uMoon, uTime;
        float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        void main() {
          vec3 d = normalize(vDir);
          float h = max(d.y, 0.0);
          vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.22, h));
          col = mix(col, uTop, smoothstep(0.16, 0.8, h));
          // 星星：把方向切成小格，少数格子里亮一颗
          vec3 p = d * 190.0;
          vec3 ip = floor(p);
          float rnd = hash(ip);
          float fall = 1.0 - smoothstep(0.05, 0.5, length(fract(p) - 0.5));
          float tw = 0.65 + 0.35 * sin(uTime * (1.0 + rnd * 3.0) + rnd * 90.0);
          float star = step(0.9965, rnd) * fall * tw * (0.5 + 1.8 * fract(rnd * 71.3));
          col += vec3(0.85, 0.92, 1.0) * star * uStars * smoothstep(0.02, 0.3, d.y);
          // 月亮
          float md = max(dot(d, uMoonDir), 0.0);
          float disc = smoothstep(0.99925, 0.99955, md);
          float halo = pow(md, 900.0) * 0.55 + pow(md, 60.0) * 0.16 + pow(md, 8.0) * 0.05;
          col += (disc * vec3(1.6, 1.52, 1.36) + halo * vec3(0.55, 0.68, 1.0)) * uMoon;
          gl_FragColor = vec4(col, 1.0);
        }`,
    })
  );
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  scene.add(sky);

  // ---------------------------------------------------------------- 灯光
  const hemi = new THREE.HemisphereLight(0x3d55a0, 0x141a2c, 0.8);
  scene.add(hemi);

  const moon = new THREE.DirectionalLight(0xa9c1ff, 2);
  moon.position.copy(MOON_DIR).multiplyScalar(16).add(new THREE.Vector3(0, 2, 0));
  moon.target.position.set(0, 2, 0);
  moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  Object.assign(moon.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 2, far: 34 });
  moon.shadow.bias = -0.0004;
  moon.shadow.normalBias = 0.025;
  moon.shadow.radius = 3;
  scene.add(moon, moon.target);

  // 正面一盏很弱的冷色补光，免得背光时树的正面死黑
  const fill = new THREE.DirectionalLight(0x8fa6d8, 0.12);
  fill.position.set(5, 4, 7);
  scene.add(fill);

  // ---------------------------------------------------------------- 雪地
  const groundUniforms = { uSparkle: { value: 1 } };
  const ground = new THREE.Mesh(buildGroundGeometry(), new THREE.MeshStandardMaterial({ color: 0xeaf0fa, roughness: 0.92, metalness: 0 }));
  ground.material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, groundUniforms);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWPos;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWPos;\nuniform float uSparkle;")
      .replace(
        "#include <emissivemap_fragment>",
        /* glsl */ `#include <emissivemap_fragment>
        {
          // 雪粒反光：随视角一闪一闪
          vec2 cell = floor(vWPos.xz * 85.0);
          float rnd = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
          vec3 vd = normalize(cameraPosition - vWPos);
          float glint = pow(max(0.0, sin(rnd * 80.0 + dot(vd, vec3(31.0, 17.0, 23.0)))), 14.0);
          float fade = 1.0 - smoothstep(3.0, 13.0, distance(cameraPosition, vWPos));
          totalEmissiveRadiance += vec3(0.75, 0.85, 1.0) * step(0.985, rnd) * glint * fade * uSparkle;
        }`
      );
  };
  ground.receiveShadow = true;
  scene.add(ground);

  // 远处的雪松林剪影，给画面纵深
  scene.add(buildForest());

  // ---------------------------------------------------------------- 后期：辉光
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.3, 0.7, 0.9);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  // ---------------------------------------------------------------- 镜头
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.enablePan = false;
  controls.minDistance = 1.6;
  controls.maxDistance = 17;
  controls.minPolarAngle = 0.35;
  controls.maxPolarAngle = 1.53;
  controls.rotateSpeed = 0.6;
  controls.zoomSpeed = 0.8;

  const HOME_TARGET = new THREE.Vector3(0, 2.5, 0);
  const homeDistance = () => Math.max(10.6, 6.4 / camera.aspect);
  const rig = { autoRotate: true, hold: false, lastInput: -10, spin: 0, anim: null, elapsed: 0 };
  const sphA = new THREE.Spherical(), sphB = new THREE.Spherical(), sph = new THREE.Spherical();
  const off = new THREE.Vector3();

  const touch = () => { rig.lastInput = rig.elapsed; };
  controls.addEventListener("start", () => { rig.anim = null; controls.enabled = true; touch(); });
  controls.addEventListener("end", touch);
  canvas.addEventListener("wheel", touch, { passive: true });

  function setPose(targetV, dir, distance) {
    controls.target.copy(targetV);
    camera.position.copy(targetV).addScaledVector(dir.clone().normalize(), distance);
    camera.lookAt(targetV);
    controls.update();
  }

  /** 飞向某点：对「相机相对目标的偏移」做球坐标插值，镜头绕着树走而不是穿过去。 */
  function flyTo(targetV, dir, distance, duration = 1.5) {
    sphA.setFromVector3(off.subVectors(camera.position, controls.target));
    sphB.setFromVector3(dir.clone().normalize().multiplyScalar(distance));
    sphB.phi = clamp(sphB.phi, controls.minPolarAngle, controls.maxPolarAngle);
    let dTheta = sphB.theta - sphA.theta;
    dTheta -= Math.round(dTheta / (Math.PI * 2)) * Math.PI * 2;
    rig.anim = { t: 0, duration, fromTarget: controls.target.clone(), toTarget: targetV.clone(), fromSph: sphA.clone(), dTheta, toSph: sphB.clone() };
    touch();
  }
  const homeDir = () => new THREE.Vector3().setFromSphericalCoords(1, 1.43, 0.42);
  function flyHome(duration = 1.8) { flyTo(HOME_TARGET, homeDir(), homeDistance(), duration); }

  // 入场：从高处远处缓缓推近
  setPose(HOME_TARGET.clone().add(new THREE.Vector3(0, 0.5, 0)), new THREE.Vector3().setFromSphericalCoords(1, 1.2, -0.25), homeDistance() * 1.55);
  function playIntro() { flyTo(HOME_TARGET, homeDir(), homeDistance(), 3.2); }

  // 面板占位：让树始终在「没被挡住的区域」正中
  const inset = { left: 0, right: 0, top: 0, bottom: 0 };
  const shift = { x: 0, y: 0 };
  function setInsets(v) { Object.assign(inset, v); }

  function applyViewOffset() {
    const w = window.innerWidth, h = window.innerHeight;
    if (Math.abs(shift.x) < 0.5 && Math.abs(shift.y) < 0.5) camera.clearViewOffset();
    else camera.setViewOffset(w, h, -shift.x, -shift.y, w, h);
  }

  const resizeListeners = [];
  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(w, h);
    composer.setPixelRatio(pixelRatio);
    composer.setSize(w, h);
    applyViewOffset();
    for (const fn of resizeListeners) fn(w, h, pixelRatio);
  }
  window.addEventListener("resize", resize);

  // ---------------------------------------------------------------- 环境参数
  const cA = new THREE.Color(), cB = new THREE.Color(), cO = new THREE.Color();
  const mixHex = (out, a, b, t) => out.copy(cA.setHex(a)).lerp(cB.setHex(b), t);
  const env = { sky: 0.8, snow: 0.4, fog: 0.25, envIntensity: 0.2 };

  function setEnvironment({ sky: s = env.sky, snow: n = env.snow, fog: f = env.fog } = {}) {
    Object.assign(env, { sky: s, snow: n, fog: f });
    const D = SKY.dusk, N = SKY.night;
    const overcast = n * 0.62; // 雪越大天越阴，星月越淡
    cO.copy(cA.setHex(SKY.overcastDusk)).lerp(cB.setHex(SKY.overcastNight), s);
    const oc = cO.clone();
    const cs = smoothstep(0, 0.7, s); // 暮色只留在滑块的前半段，过了中间就是纯粹的夜
    mixHex(skyUniforms.uTop.value, D.top, N.top, cs).lerp(oc, overcast * 0.75);
    mixHex(skyUniforms.uMid.value, D.mid, N.mid, cs).lerp(oc, overcast * 0.9);
    mixHex(skyUniforms.uHorizon.value, D.horizon, N.horizon, cs).lerp(oc, overcast);
    skyUniforms.uStars.value = smoothstep(0.15, 0.7, s) * (1 - n * 0.9);
    skyUniforms.uMoon.value = lerp(0.55, 1, s) * (1 - n * 0.75);

    scene.fog.color.copy(skyUniforms.uHorizon.value).lerp(skyUniforms.uMid.value, 0.35);
    scene.fog.density = 0.008 + f * 0.07 + n * 0.014;

    mixHex(hemi.color, D.hemiSky, N.hemiSky, s).lerp(oc, overcast * 0.5);
    mixHex(hemi.groundColor, D.hemiGround, N.hemiGround, s);
    hemi.intensity = lerp(D.hemi, N.hemi, s) * (1 + overcast * 0.5);
    moon.intensity = lerp(D.moon, N.moon, s) * (1 - n * 0.6);
    fill.intensity = lerp(0.35, 0.1, s);
    env.envIntensity = lerp(D.env, N.env, s);
    scene.environmentIntensity = env.envIntensity;
    groundUniforms.uSparkle.value = lerp(0.5, 1.3, s) * (1 - f * 0.6);
  }
  setEnvironment();

  // ---------------------------------------------------------------- 每帧
  let slow = 0;
  function update(elapsed, dt) {
    rig.elapsed = elapsed;
    skyUniforms.uTime.value = elapsed;

    if (rig.anim) {
      const a = rig.anim;
      a.t = Math.min(1, a.t + dt / a.duration);
      const e = easeInOut(a.t);
      controls.target.lerpVectors(a.fromTarget, a.toTarget, e);
      sph.radius = lerp(a.fromSph.radius, a.toSph.radius, e);
      sph.phi = lerp(a.fromSph.phi, a.toSph.phi, e);
      sph.theta = a.fromSph.theta + a.dTheta * e;
      camera.position.setFromSpherical(sph).add(controls.target);
      camera.lookAt(controls.target);
      if (a.t >= 1) { rig.anim = null; touch(); controls.update(); }
    } else {
      // 闲置自转：用户动过镜头后等几秒再转，正在看照片时不转
      const idle = rig.autoRotate && !rig.hold && elapsed - rig.lastInput > 3.5;
      rig.spin = clamp(rig.spin + (idle ? dt : -dt * 3) * 0.6, 0, 1);
      if (rig.spin > 0) {
        off.subVectors(camera.position, controls.target).applyAxisAngle(UP, dt * 0.085 * rig.spin);
        camera.position.copy(controls.target).add(off);
      }
      controls.update();
    }

    const k = 1 - Math.exp(-dt * 6);
    shift.x += ((inset.left - inset.right) / 2 - shift.x) * k;
    shift.y += ((inset.top - inset.bottom) / 2 - shift.y) * k;
    applyViewOffset();

    // 画质自适应：持续掉帧就逐级降低像素比
    if (dt > 0.034) slow++; else slow = Math.max(0, slow - 2);
    if (slow > 90 && pixelRatio > 1) {
      pixelRatio = Math.max(1, pixelRatio - 0.25);
      slow = 0;
      resize();
    }
  }

  function render() { composer.render(); }
  function refreshShadow() { renderer.shadowMap.needsUpdate = true; }

  return {
    renderer, scene, camera, controls, composer, bloom, envTex, rig, env,
    update, render, resize, refreshShadow, setEnvironment, setInsets,
    flyTo, flyHome, playIntro,
    onResize: (fn) => resizeListeners.push(fn),
    get pixelRatio() { return pixelRatio; },
  };
}

function buildGroundGeometry() {
  // 极坐标网格：树下密、远处疏
  const rings = 70, segs = 120, R = 180;
  const pos = [], idx = [];
  pos.push(0, groundHeight(0, 0), 0);
  for (let i = 1; i <= rings; i++) {
    const r = R * Math.pow(i / rings, 2.6);
    for (let k = 0; k < segs; k++) {
      const a = (k / segs) * Math.PI * 2;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      pos.push(x, groundHeight(x, z), z);
    }
  }
  for (let k = 0; k < segs; k++) idx.push(0, 1 + ((k + 1) % segs), 1 + k);
  for (let i = 1; i < rings; i++) {
    const a0 = 1 + (i - 1) * segs, b0 = 1 + i * segs;
    for (let k = 0; k < segs; k++) {
      const k1 = (k + 1) % segs;
      idx.push(a0 + k, a0 + k1, b0 + k, a0 + k1, b0 + k1, b0 + k);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function buildForest() {
  const rand = mulberry32(99);
  // 一棵剪影树：几层圆锥 + 顶部落雪色
  const parts = [];
  const tiers = 5;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const cone = new THREE.ConeGeometry(lerp(0.3, 0.08, t), lerp(0.42, 0.3, t), 9, 1, true);
    cone.translate(0, 0.28 + t * 0.62, 0);
    parts.push(cone);
  }
  const trunk = new THREE.CylinderGeometry(0.035, 0.05, 0.3, 6);
  trunk.translate(0, 0.12, 0);
  parts.push(trunk);
  const pos = [], nor = [], col = [], idx = [];
  let base = 0;
  for (const p of parts) {
    const P = p.attributes.position, Nn = p.attributes.normal;
    p.computeBoundingBox();
    const y0 = p.boundingBox.min.y, hh = p.boundingBox.max.y - y0;
    for (let i = 0; i < P.count; i++) {
      pos.push(P.getX(i), P.getY(i), P.getZ(i));
      nor.push(Nn.getX(i), Nn.getY(i), Nn.getZ(i));
      // 每层圆锥上缘偏白，像压着雪
      const local = p === trunk ? 0 : smoothstep(0.0, 1.0, (P.getY(i) - y0) / hh);
      if (p === trunk) col.push(0.12, 0.09, 0.07);
      else { const w = Math.pow(local, 3) * 0.55; col.push(lerp(0.02, 0.5, w), lerp(0.05, 0.58, w), lerp(0.045, 0.7, w)); }
    }
    for (let i = 0; i < p.index.count; i++) idx.push(p.index.getX(i) + base);
    base += P.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);

  const count = 190;
  const mesh = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }), count);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const a = rand() * Math.PI * 2;
    const r = 19 + Math.pow(rand(), 1.3) * 85;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const h = 4 + rand() * 4.5 + r * 0.05;
    p.set(x, groundHeight(x, z) - 0.3, z);
    q.setFromAxisAngle(UP, rand() * 6.28);
    s.set(h * (0.8 + rand() * 0.35), h, h * (0.8 + rand() * 0.35));
    mesh.setMatrixAt(i, m.compose(p, q, s));
  }
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}
