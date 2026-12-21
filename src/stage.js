import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { clamp, lerp, smoothstep, makeNoise2D, mulberry32, easeInOut, W, GLOBE_R, GLOBE_C, HOME_ANG, LITE } from "./util.js";
import { createSky, MOON_DIR } from "./sky.js";
import { makePineGeometry } from "./pine.js";

const UP = new THREE.Vector3(0, 1, 0);
export const MAX_POOLS = 14;

/* 天色两端：0 = 蓝调黄昏，1 = 深夜。下雪时再往「阴天」方向混。 */
const SKY = {
  dusk: { top: 0x16244d, mid: 0x3a4a86, horizon: 0xd08f7c, hemiSky: 0x7f93d8, hemiGround: 0x4a4458, hemi: 0.85, moon: 0.7, env: 0.22 },
  night: { top: 0x02040c, mid: 0x07102a, horizon: 0x152a55, hemiSky: 0x2c4590, hemiGround: 0x0c1226, hemi: 0.3, moon: 1.3, env: 0.06 },
  overcastDusk: 0x5d6380,
  overcastNight: 0x141c36,
};

const noise = makeNoise2D(7);

/** 雪地高度：树下一个小雪堆，村子附近只有缓坡，越远起伏越大。 */
export function groundHeight(x, z) {
  const r = Math.hypot(x, z);
  const dunes = (noise(x * 0.09 + 31, z * 0.09 + 17, 4) - 0.5) * 2;
  const fine = (noise(x * 0.7, z * 0.7, 3) - 0.5) * 0.06;
  const far = smoothstep(6, 26, r);
  return 0.11 * Math.exp(-(r * r) / 1.3) + dunes * (0.07 + far * 1.7) * smoothstep(1.2, 5, r) + fine * smoothstep(0.8, 3, r);
}

export function createStage(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  let pixelRatio = Math.min(window.devicePixelRatio || 1, LITE ? 1.5 : 2);
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false; // 月光下的影子只烘一次，挂/摘照片后再刷新

  const scene = new THREE.Scene();
  const world = new THREE.Group(); // 球里的一切都在这里面，摇水晶球时整个一起晃
  scene.add(world);
  const camera = new THREE.PerspectiveCamera(36, window.innerWidth / window.innerHeight, 0.1, 900);

  // 环境反射：彩球、金珠、星星全靠它才有金属感
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  pmrem.dispose();

  scene.fog = new THREE.FogExp2(0x1a2644, 0.02);

  // ---------------------------------------------------------------- 天空（也是水晶球的内壁）
  const sky = createSky();
  const skyU = sky.uniforms;
  world.add(sky.mesh);

  // ---------------------------------------------------------------- 灯光
  const hemi = new THREE.HemisphereLight(0x3d55a0, 0x141a2c, 0.8);
  scene.add(hemi);

  // 光比画面里的月亮高一些，影子才不会拖得没边
  const moonLightDir = new THREE.Vector3(MOON_DIR.x, 0.46, MOON_DIR.z).normalize();
  const moon = new THREE.DirectionalLight(0x8eaeff, 2);
  moon.position.copy(moonLightDir).multiplyScalar(18).add(new THREE.Vector3(0, 1.6, 0));
  moon.target.position.set(0, 1.6, 0);
  moon.castShadow = true;
  moon.shadow.mapSize.setScalar(LITE ? 2048 : 4096);
  Object.assign(moon.shadow.camera, { left: -6.6, right: 6.6, top: 6, bottom: -6, near: 2, far: 38 });
  moon.shadow.bias = -0.0004;
  moon.shadow.normalBias = 0.02;
  moon.shadow.radius = 3;
  scene.add(moon, moon.target);

  // 正面一盏很弱的冷色补光，免得背光时树的正面死黑
  const fill = new THREE.DirectionalLight(0x8fa6d8, 0.12);
  fill.position.set(5, 4, 7);
  scene.add(fill);

  // ---------------------------------------------------------------- 雪地
  // uPools：村子里每扇窗、每盏路灯落在雪上的一小片暖光（x, z, 半径, 点亮次序）
  const groundU = {
    uSparkle: { value: 1 }, uTime: { value: 0 },
    uPools: { value: Array.from({ length: MAX_POOLS }, () => new THREE.Vector4(0, 0, 0.001, 9)) },
    uVillage: { value: 0 }, uTrain: { value: new THREE.Vector4(0, 0, 0, 0) },
    uWave: { value: new THREE.Vector2(-5, 0) }, uAuroraG: { value: 0 },
    ...W,
  };
  const ground = new THREE.Mesh(
    buildGroundGeometry(),
    new THREE.MeshStandardMaterial({ color: 0xc9d7f2, roughness: 0.9, metalness: 0, bumpMap: snowBump(), bumpScale: 1.6 })
  );
  ground.material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, groundU);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWPos;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vWPos;
        uniform float uSparkle, uTime, uVillage, uR, uAuroraG;
        uniform vec3 uC; uniform vec4 uPools[${MAX_POOLS}]; uniform vec4 uTrain; uniform vec2 uWave;`
      )
      .replace("#include <clipping_planes_fragment>", "#include <clipping_planes_fragment>\nif (distance(vWPos, uC) > uR - 0.01) discard;")
      .replace(
        "#include <emissivemap_fragment>",
        /* glsl */ `#include <emissivemap_fragment>
        {
          // 雪粒反光：随视角一闪一闪
          vec2 cell = floor(vWPos.xz * 95.0);
          float rnd = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
          vec3 vd = normalize(cameraPosition - vWPos);
          float glint = pow(max(0.0, sin(rnd * 80.0 + dot(vd, vec3(31.0, 17.0, 23.0)))), 14.0);
          float fade = 1.0 - smoothstep(4.0, 17.0, distance(cameraPosition, vWPos));
          totalEmissiveRadiance += vec3(0.75, 0.85, 1.0) * step(0.982, rnd) * glint * fade * uSparkle;
          // 窗户和路灯的暖光
          vec3 warm = vec3(0.0);
          for (int i = 0; i < ${MAX_POOLS}; i++) {
            vec2 dd = vWPos.xz - uPools[i].xy;
            float on = clamp((uVillage * 1.2 - uPools[i].w) * 8.0, 0.0, 1.0);
            warm += vec3(1.0, 0.50, 0.17) * exp(-dot(dd, dd) / (uPools[i].z * uPools[i].z)) * on;
          }
          // 小火车的车头灯：一道向前的光锥
          vec2 td = vWPos.xz - uTrain.xy; float along = dot(td, uTrain.zw), across = dot(td, vec2(-uTrain.w, uTrain.z));
          float ck = across / (0.07 + max(along, 0.0) * 0.32);
          warm += vec3(1.0, 0.72, 0.36) * step(0.0, along) * exp(-max(along, 0.0) * 1.7) * exp(-min(ck * ck, 60.0)) * 0.85 * uVillage;
          // 星星落定那一刻，光从树下荡开
          float wk = (length(vWPos.xz) - uWave.x) / (0.35 + max(uWave.x, 0.0) * 0.05), wv = exp(-min(wk * wk, 60.0)) * uWave.y;
          warm += vec3(1.0, 0.72, 0.38) * wv;
          totalEmissiveRadiance += warm * diffuseColor.rgb * 0.62;
          // 极光映在雪上的一点绿
          totalEmissiveRadiance += vec3(0.05, 0.42, 0.30) * uAuroraG * 0.075 * (0.7 + 0.3 * sin(uTime * 0.23 + vWPos.x * 0.12));
        }`
      );
  };
  ground.receiveShadow = true;
  world.add(ground);

  // 远处的雪松林
  const forest = buildForest();
  world.add(forest);

  // ---------------------------------------------------------------- 后期：辉光 + 调色
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.3, 0.7, 0.9);
  composer.addPass(bloom);
  const grade = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uVig: { value: 0.5 }, uFlash: { value: 0 }, uSeed: { value: 0 }, uAspect: { value: 1 } },
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: /* glsl */ `
      varying vec2 vUv; uniform sampler2D tDiffuse; uniform float uVig, uFlash, uSeed, uAspect;
      void main() {
        vec3 c = texture2D(tDiffuse, vUv).rgb;
        vec2 p = (vUv - 0.5) * vec2(mix(1.0, uAspect, 0.35), 1.0);
        c *= 1.0 - uVig * smoothstep(0.28, 0.92, length(p));
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(l), c, 1.1);                                    // 稍微浓一点
        c += vec3(-0.0015, 0.0, 0.004) * (1.0 - smoothstep(0.0, 0.25, l)); // 暗部偏蓝
        c *= 1.0 + uFlash * 2.2;
        c += vec3(1.0, 0.72, 0.38) * uFlash * 0.6 * exp(-dot(vUv - vec2(0.5, 0.72), vUv - vec2(0.5, 0.72)) * 9.0);
        float n = fract(sin(dot(gl_FragCoord.xy + uSeed, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
        c += n * (0.006 + 0.02 * sqrt(max(l, 0.0)) * 0.5);           // 极轻的颗粒，顺便消掉夜空的色带
        gl_FragColor = vec4(max(c, 0.0), 1.0);
      }`,
  });
  composer.addPass(grade);
  composer.addPass(new OutputPass());

  // ---------------------------------------------------------------- 镜头
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.enablePan = false;
  controls.rotateSpeed = 0.6;
  controls.zoomSpeed = 0.8;

  /* 两个落脚点：
   *   in  站在雪地里，绕着树走
   *   out 坐在书桌前，看着水晶球
   * 中间那段（穿过玻璃）不停留：滚轮拉过头就自动飞过去。 */
  const HOME_TARGET = new THREE.Vector3(0, 2.62, 0), OUT_TARGET = new THREE.Vector3(0, 1.5, 0);
  const homeDistance = () => Math.max(12.3, 6.9 / camera.aspect);
  const outDistance = () => Math.max(28.5, 23.5 / camera.aspect);
  const homeDir = () => new THREE.Vector3().setFromSphericalCoords(1, 1.475, HOME_ANG);
  const outDir = () => new THREE.Vector3().setFromSphericalCoords(1, 1.35, HOME_ANG);
  const rig = { mode: "in", autoRotate: true, hold: false, lastInput: -10, spin: 0, anim: null, script: null, elapsed: 0, reveal: 0, tremble: 0, onMode: null };
  const sphA = new THREE.Spherical(), sphB = new THREE.Spherical(), sph = new THREE.Spherical();
  const off = new THREE.Vector3();

  function applyLimits() {
    const h = homeDistance(), o = outDistance();
    if (rig.mode === "in") Object.assign(controls, { minDistance: 1.6, maxDistance: h * 1.42, minPolarAngle: 0.35, maxPolarAngle: 1.53 });
    else Object.assign(controls, { minDistance: o * 0.8, maxDistance: o * 1.45, minPolarAngle: 0.75, maxPolarAngle: 1.47 });
  }
  function setMode(m) {
    if (rig.mode === m) return;
    rig.mode = m;
    applyLimits();
    rig.onMode?.(m);
  }
  applyLimits();

  const touch = () => { rig.lastInput = rig.elapsed; };
  controls.addEventListener("start", () => { if (!rig.anim?.lock) rig.anim = null; touch(); });
  controls.addEventListener("end", touch);
  canvas.addEventListener("wheel", touch, { passive: true });

  function setPose(targetV, dir, distance) {
    controls.target.copy(targetV);
    camera.position.copy(targetV).addScaledVector(dir.clone().normalize(), distance);
    camera.lookAt(targetV);
  }

  /** 飞向某点：对「相机相对目标的偏移」做球坐标插值，镜头绕着树走而不是穿过去。 */
  function flyTo(targetV, dir, distance, duration = 1.5, { lock = false, ease = easeInOut, turn = 0 } = {}) {
    sphA.setFromVector3(off.subVectors(camera.position, controls.target));
    sphB.setFromVector3(dir.clone().normalize().multiplyScalar(distance));
    sphB.phi = clamp(sphB.phi, 0.35, 1.53);
    let dTheta = sphB.theta - sphA.theta;
    dTheta -= Math.round(dTheta / (Math.PI * 2)) * Math.PI * 2;
    dTheta += turn;
    // 距离按对数插值：从一片叶子退到一间屋子，看起来是匀速的
    rig.anim = { t: 0, duration, ease, lock, fromTarget: controls.target.clone(), toTarget: targetV.clone(), fromSph: sphA.clone(), dTheta, toSph: sphB.clone() };
    if (lock) controls.enabled = false;
    touch();
  }
  function flyHome(duration = 1.8) {
    const crossing = rig.mode === "out";
    setMode("in");
    const cur = crossing ? off.subVectors(camera.position, controls.target) : null;
    // 从书桌飞回去时保持当前方位，像径直扎进球里
    const dir = crossing ? new THREE.Vector3().setFromSphericalCoords(1, 1.475, Math.atan2(cur.x, cur.z)) : homeDir();
    flyTo(HOME_TARGET, dir, homeDistance(), crossing ? 4.2 : duration, { lock: crossing });
  }
  function flyOut(duration = 5.2, { front = true } = {}) {
    setMode("out");
    off.subVectors(camera.position, controls.target);
    const dir = front ? outDir() : new THREE.Vector3().setFromSphericalCoords(1, 1.33, Math.atan2(off.x, off.z));
    flyTo(OUT_TARGET, dir, outDistance(), duration, { lock: true });
  }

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
    grade.uniforms.uAspect.value = w / h;
    applyLimits();
    applyViewOffset();
    for (const fn of resizeListeners) fn(w, h, pixelRatio);
  }
  window.addEventListener("resize", resize);
  grade.uniforms.uAspect.value = camera.aspect;

  // ---------------------------------------------------------------- 环境参数
  const cA = new THREE.Color(), cB = new THREE.Color(), cO = new THREE.Color();
  const mixHex = (out, a, b, t) => out.copy(cA.setHex(a)).lerp(cB.setHex(b), t);
  const env = { sky: 0.8, snow: 0.4, fog: 0.25, aurora: 0, dim: 0, envIntensity: 0.2 };

  /** dim：开场时世界还没醒，月光和天色都压暗一些。 */
  function setEnvironment({ sky: s = env.sky, snow: n = env.snow, fog: f = env.fog, aurora: au = env.aurora, dim = env.dim } = {}) {
    Object.assign(env, { sky: s, snow: n, fog: f, aurora: au, dim });
    const D = SKY.dusk, N = SKY.night, g = W.uG.value;
    const overcast = smoothstep(0.3, 1, n) * 0.8; // 小雪不挡星星，雪大了天才阴下来
    cO.copy(cA.setHex(SKY.overcastDusk)).lerp(cB.setHex(SKY.overcastNight), s);
    const oc = cO.clone();
    const cs = smoothstep(0, 0.7, s); // 暮色只留在滑块的前半段，过了中间就是纯粹的夜
    const lum = 1 - dim * 0.45;
    mixHex(skyU.uTop.value, D.top, N.top, cs).lerp(oc, overcast * 0.75).multiplyScalar(lum);
    mixHex(skyU.uMid.value, D.mid, N.mid, cs).lerp(oc, overcast * 0.9).multiplyScalar(lum);
    mixHex(skyU.uHorizon.value, D.horizon, N.horizon, cs).lerp(oc, overcast).multiplyScalar(lum);
    skyU.uStars.value = smoothstep(0.15, 0.7, s) * (1 - overcast);
    skyU.uMoon.value = lerp(0.6, 1, s) * (1 - overcast * 0.85);
    skyU.uAurora.value = au * smoothstep(0.1, 0.7, s) * (1 - overcast * 0.8);
    skyU.uHaze.value = clamp(overcast * 0.75 + smoothstep(0.3, 1, f) * 0.6, 0, 0.94) * (1 - g);
    groundU.uAuroraG.value = skyU.uAurora.value;

    scene.fog.color.copy(skyU.uHorizon.value).lerp(skyU.uMid.value, 0.35);
    // 退到球外时雾要收掉，不然隔着二十多个单位的「空气」什么都看不清
    scene.fog.density = (0.006 + f * 0.05 + overcast * 0.03) * lerp(1, 0.08, smoothstep(0, 0.8, g));

    mixHex(hemi.color, D.hemiSky, N.hemiSky, s).lerp(oc, overcast * 0.5);
    mixHex(hemi.groundColor, D.hemiGround, N.hemiGround, s);
    hemi.intensity = lerp(D.hemi, N.hemi, s) * (1 + overcast * 0.6) * lum;
    moon.intensity = lerp(D.moon, N.moon, s) * (1 - overcast * 0.7) * (1 - dim * 0.25);
    fill.intensity = lerp(0.35, 0.1, s);
    env.envIntensity = lerp(D.env, N.env, s);
    scene.environmentIntensity = env.envIntensity;
    groundU.uSparkle.value = lerp(0.5, 1.4, s) * (1 - f * 0.6);
  }
  setEnvironment();

  // ---------------------------------------------------------------- 每帧
  /** 镜头退到哪儿 → 玻璃缩到多大。整段都由距离决定，所以不管怎么飞都连续。 */
  function updateGlobe() {
    const d = camera.position.distanceTo(controls.target);
    const a = Math.log(homeDistance() * 1.36), b = Math.log(outDistance() * 0.94);
    const g = clamp((Math.log(d) - a) / (b - a), 0, 1);
    W.uG.value = g;
    W.uR.value = Math.exp(lerp(Math.log(400), Math.log(GLOBE_R), smoothstep(0, 1, Math.pow(g, 0.8))));
    // 球心跟着半径一起抬高：不管罩子多大，它和雪地相交的那一圈始终在 y = 0
    sky.mesh.position.copy(GLOBE_C).multiplyScalar(W.uR.value / GLOBE_R);
    W.uC.value.copy(sky.mesh.position);
    world.localToWorld(W.uC.value);
    sky.mesh.scale.setScalar(W.uR.value);
    W.uOut.value = camera.position.distanceTo(W.uC.value) > W.uR.value * 0.999 ? 1 : 0;
    forest.visible = g < 0.97;
    rig.reveal = g;
    const near = W.uOut.value ? 1.2 : 0.1;
    if (camera.near !== near) { camera.near = near; camera.updateProjectionMatrix(); }
  }

  let slow = 0;
  function update(elapsed, dt) {
    rig.elapsed = elapsed;
    skyU.uTime.value = groundU.uTime.value = elapsed;

    if (rig.script) {
      rig.script(dt);
    } else if (rig.anim) {
      const a = rig.anim;
      a.t = Math.min(1, a.t + dt / a.duration);
      const e = a.ease(a.t);
      controls.target.lerpVectors(a.fromTarget, a.toTarget, e);
      sph.radius = Math.exp(lerp(Math.log(a.fromSph.radius), Math.log(a.toSph.radius), e));
      sph.phi = lerp(a.fromSph.phi, a.toSph.phi, e);
      sph.theta = a.fromSph.theta + a.dTheta * e;
      camera.position.setFromSpherical(sph).add(controls.target);
      camera.lookAt(controls.target);
      if (a.t >= 1) { rig.anim = null; controls.enabled = true; touch(); controls.update(); }
    } else {
      // 闲置自转：用户动过镜头后等几秒再转，正在看照片时不转
      const idle = rig.autoRotate && !rig.hold && elapsed - rig.lastInput > 3.5;
      rig.spin = clamp(rig.spin + (idle ? dt : -dt * 3) * 0.6, 0, 1);
      if (rig.spin > 0) {
        off.subVectors(camera.position, controls.target);
        if (rig.mode === "in") off.applyAxisAngle(UP, dt * 0.075 * rig.spin);
        else {
          // 书桌前不绕圈，只在正面左右轻轻晃
          const th = Math.atan2(off.x, off.z), want = HOME_ANG + Math.sin(elapsed * 0.13) * 0.24;
          let dth = want - th;
          dth -= Math.round(dth / (Math.PI * 2)) * Math.PI * 2;
          off.applyAxisAngle(UP, dth * (1 - Math.exp(-dt * 0.35)) * rig.spin);
        }
        camera.position.copy(controls.target).add(off);
      }
      controls.update();
      // 拉过头 / 推过头：自动穿过玻璃
      const d = camera.position.distanceTo(controls.target);
      if (!rig.hold) {
        if (rig.mode === "in" && d > homeDistance() * 1.36) flyOut(5.2, { front: false });
        else if (rig.mode === "out" && d < outDistance() * 0.86) flyHome();
      }
    }
    if (rig.tremble > 0.001) {
      const q = rig.tremble;
      camera.position.x += Math.sin(elapsed * 47) * 0.02 * q;
      camera.position.y += Math.sin(elapsed * 39 + 1) * 0.02 * q;
    }
    world.updateMatrixWorld();
    updateGlobe();

    const k = 1 - Math.exp(-dt * 6);
    shift.x += ((inset.left - inset.right) / 2 - shift.x) * k;
    shift.y += ((inset.top - inset.bottom) / 2 - shift.y) * k;
    applyViewOffset();
    grade.uniforms.uSeed.value = (elapsed * 61.7) % 97;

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
    renderer, scene, world, camera, controls, composer, bloom, grade, envTex, rig, env, sky, groundU, moon,
    HOME_TARGET, OUT_TARGET, homeDistance, outDistance, homeDir, outDir, setPose, setMode,
    update, render, resize, refreshShadow, setEnvironment, setInsets,
    flyTo, flyHome, flyOut,
    /** 指针松开后把镜头控制还给用户，除非正在穿玻璃。 */
    releaseControls() { controls.enabled = !rig.anim?.lock && !rig.script; },
    onResize: (fn) => resizeListeners.push(fn),
    get pixelRatio() { return pixelRatio; },
  };
}

/** 可平铺的雪面细纹。 */
function snowBump() {
  const N = 256, c = document.createElement("canvas");
  c.width = c.height = N;
  const g = c.getContext("2d"), img = g.createImageData(N, N), rand = mulberry32(3);
  const grids = [8, 16, 32, 64].map((n) => ({ n, v: Float32Array.from({ length: n * n }, rand) }));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let v = 0, amp = 0.5;
    for (const { n, v: t } of grids) {
      const fx = (x / N) * n, fy = (y / N) * n, ix = Math.floor(fx), iy = Math.floor(fy);
      const ux = smoothstep(0, 1, fx - ix), uy = smoothstep(0, 1, fy - iy), jx = (ix + 1) % n, jy = (iy + 1) % n;
      v += amp * lerp(lerp(t[iy * n + ix], t[iy * n + jx], ux), lerp(t[jy * n + ix], t[jy * n + jx], ux), uy);
      amp *= 0.55;
    }
    img.data.set([v * 235, v * 235, v * 235, 255], (y * N + x) * 4);
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function buildGroundGeometry() {
  // 极坐标网格：树下密、远处疏
  const rings = 120, segs = 180, R = 220;
  const pos = [], uv = [], idx = [];
  pos.push(0, groundHeight(0, 0), 0);
  uv.push(0, 0);
  for (let i = 1; i <= rings; i++) {
    const r = R * Math.pow(i / rings, 2.4);
    for (let k = 0; k < segs; k++) {
      const a = (k / segs) * Math.PI * 2;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      pos.push(x, groundHeight(x, z), z);
      uv.push(x * 0.42, z * 0.42);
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
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function buildForest() {
  const rand = mulberry32(99);
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide });
  // 玻璃缩回来的时候，林子一棵棵缩进雪里；离镜头太近的也收起来，免得挡住树
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, W);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uR; uniform vec3 uC;").replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      {
        vec3 ip = instanceMatrix[3].xyz;
        transformed *= smoothstep(2.0, 9.0, uR - distance(ip, uC)) * smoothstep(3.0, 7.0, distance(ip.xz, cameraPosition.xz));
      }`
    );
  };
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const moonAz = Math.atan2(MOON_DIR.x, MOON_DIR.z);
  const spots = [];
  while (spots.length < 330) {
    const a = rand() * Math.PI * 2, r = 17 + Math.pow(rand(), 1.25) * 105;
    let da = Math.abs(a - moonAz) % (Math.PI * 2);
    if (da > Math.PI) da = Math.PI * 2 - da;
    if (da < 0.16 && r > 0) { if (rand() < 0.85) continue; } // 给月亮留一条缝
    const x = Math.sin(a) * r, z = Math.cos(a) * r;
    const h = (2.6 + rand() * 3.4 + r * 0.035) * (da < 0.3 ? 0.6 : 1);
    spots.push([x, z, h]);
  }
  for (let v = 0; v < 3; v++) {
    const list = spots.filter((_, i) => i % 3 === v);
    const mesh = new THREE.InstancedMesh(makePineGeometry(mulberry32(200 + v), { tiers: 11 }), mat, list.length);
    list.forEach(([x, z, h], i) => {
      p.set(x, groundHeight(x, z) - 0.15, z);
      q.setFromAxisAngle(UP, rand() * 6.28);
      s.set(h * (0.85 + rand() * 0.3), h, h * (0.85 + rand() * 0.3));
      mesh.setMatrixAt(i, m.compose(p, q, s));
    });
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  return group;
}
