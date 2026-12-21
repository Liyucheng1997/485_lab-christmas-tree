import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mulberry32, lerp, smoothstep, radialTexture, W, GLOBE_R, GLOBE_C, HOME_ANG } from "./util.js";
import { MOON_DIR } from "./sky.js";

/* 玻璃外面的世界：水晶球的玻璃和底座，还有它待着的那张书桌 —— 窗、蜡烛、热可可、松枝、一封信。
 * 只有镜头退到玻璃外面才画。 */

const TAU = Math.PI * 2;
const DESK_Y = -3.42;

export function createGlobe(stage, tree) {
  const rand = mulberry32(12);
  const R = (a, b) => a + rand() * (b - a);
  const { envTex } = stage;
  const roomTex = paintRoom();
  stage.sky.uniforms.tRoom.value = roomTex;

  // ================================================================ 玻璃（跟着世界一起晃）
  const globe = new THREE.Group();
  const glassU = { ...W, tRoom: { value: roomTex }, uTime: { value: 0 }, uFlick: { value: 1 } };
  const glass = new THREE.Mesh(
    new THREE.SphereGeometry(1, 96, 64),
    new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: glassU, blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation,
      vertexShader: /* glsl */ `
        varying vec3 vP, vN, vL;
        void main() {
          vL = position;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vP = wp.xyz; vN = normalize(mat3(modelMatrix) * position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */ `
        #define PI 3.14159265
        varying vec3 vP, vN, vL;
        uniform sampler2D tRoom; uniform float uTime, uFlick, uG;
        vec3 room(vec3 d) {
          vec3 c = texture2D(tRoom, vec2(atan(d.x, d.z) / (2.0 * PI) + 0.5, asin(clamp(d.y, -1.0, 1.0)) / PI + 0.5)).rgb;
          return c * (1.0 + 3.0 * c);
        }
        void main() {
          vec3 V = normalize(vP - cameraPosition), N = normalize(vN);
          float ndv = max(-dot(V, N), 0.0);
          float F = 0.035 + 0.965 * pow(1.0 - ndv, 4.2);
          vec3 refl = room(reflect(V, N)) * uFlick;
          // 内壁的第二层反光：方向相反、更弱，玻璃才有厚度
          vec3 refl2 = room(reflect(V, normalize(N * vec3(-0.55, -0.55, 1.0) + vec3(0.0, 0.1, 0.0))));
          vec3 c = refl * F * 1.35 + refl2 * 0.035;
          float rim = smoothstep(0.32, 0.0, ndv);
          c += vec3(0.55, 0.68, 0.95) * pow(rim, 3.0) * 0.16;
          // 左上角一弯柔和的窗光
          vec3 hl = normalize(vec3(-0.55, 0.62, 0.56));
          float s = dot(normalize(vL), hl);
          float arc = smoothstep(0.90, 0.955, s) * (1.0 - smoothstep(0.962, 0.985, s));
          c += vec3(0.62, 0.78, 1.0) * arc * 0.13;
          // 靠近底座的地方结了一点霜
          float n = fract(sin(dot(floor(vL.xz * 130.0), vec2(12.9898, 78.233))) * 43758.5453);
          float frost = smoothstep(-0.20, -0.44, vL.y) * (0.45 + 0.55 * n);
          c += vec3(0.75, 0.84, 1.0) * frost * 0.12;
          float a = clamp(F * 0.75 + frost * 0.22, 0.0, 0.92);
          float on = smoothstep(0.55, 0.85, uG);
          gl_FragColor = vec4(c, a) * on;
        }`,
    })
  );
  glass.renderOrder = 20;
  glass.frustumCulled = false;
  globe.add(glass);

  // ---- 底座：黄铜圈 + 胡桃木
  const wood = woodTexture(false), woodDark = woodTexture(true);
  const brass = new THREE.MeshStandardMaterial({ color: 0xc9973f, metalness: 1, roughness: 0.27, envMap: envTex, envMapIntensity: 0.55 });
  const walnut = new THREE.MeshPhysicalMaterial({ map: woodDark, color: 0xb58a6a, roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.25, envMap: envTex, envMapIntensity: 0.28 });
  const base = new THREE.Group();
  globe.add(base);
  const lathe = (pts, mat) => {
    // 车削要自下而上给点，法线才朝外
    const m = new THREE.Mesh(new THREE.LatheGeometry(pts.toReversed().map(([x, y]) => new THREE.Vector2(x, y)), 128), mat);
    base.add(m);
    return m;
  };
  lathe([[5.9, 0.16], [6.06, 0.2], [6.22, 0.17], [6.36, 0.05], [6.42, -0.12], [6.36, -0.26], [6.3, -0.3]], brass);
  lathe([[6.28, -0.28], [6.5, -0.36], [6.72, -0.55], [6.76, -0.78], [6.62, -0.98], [6.42, -1.1], [6.36, -1.24], [6.42, -2.3], [6.52, -2.42], [6.86, -2.52], [7.12, -2.72], [7.22, -2.98], [7.2, -3.3], [7.08, -3.42], [0.01, -3.42]], walnut);
  lathe([[6.4, -1.12], [6.5, -1.16], [6.5, -1.24], [6.4, -1.28]], brass);
  lathe([[6.44, -2.3], [6.58, -2.34], [6.58, -2.42], [6.48, -2.46]], brass);
  // 铭牌：贴着底座的弧面
  {
    const arc = 0.78, h = 0.84, r = 6.47;
    const plateGeo = new THREE.CylinderGeometry(r, r - 0.02, h, 40, 1, true, HOME_ANG - arc / 2, arc);
    const plate = new THREE.Mesh(plateGeo, new THREE.MeshStandardMaterial({ map: plateTexture(), metalness: 0.85, roughness: 0.32, envMap: envTex, envMapIntensity: 0.75, side: THREE.DoubleSide }));
    plate.position.y = -1.77;
    base.add(plate);
  }
  // 世界里的雪地在圆周处起伏，补一圈堆雪把缝藏住
  {
    const bank = new THREE.Mesh(new THREE.TorusGeometry(5.93, 0.13, 10, 160), new THREE.MeshStandardMaterial({ color: 0xe6edfa, roughness: 0.95 }));
    bank.rotation.x = Math.PI / 2; bank.position.y = 0.06; bank.scale.z = 1.3;
    base.add(bank);
  }
  stage.world.add(globe);

  // ================================================================ 房间
  const room = new THREE.Group();
  room.rotation.y = HOME_ANG; // 本地 +z 朝着坐在桌前的人，+x 是右手边
  stage.scene.add(room);

  const backdrop = new THREE.Mesh(
    new THREE.SphereGeometry(500, 48, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
      uniforms: { tRoom: { value: roomTex }, uTime: { value: 0 } },
      vertexShader: "varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: /* glsl */ `
        #define PI 3.14159265
        varying vec3 vP; uniform sampler2D tRoom; uniform float uTime;
        void main() {
          vec3 d = normalize(vP - cameraPosition);
          vec3 c = texture2D(tRoom, vec2(atan(d.x, d.z) / (2.0 * PI) + 0.5, asin(clamp(d.y, -1.0, 1.0)) / PI + 0.5)).rgb;
          gl_FragColor = vec4(c * (0.72 + 1.5 * c), 1.0);
        }`,
    })
  );
  backdrop.renderOrder = -20;
  backdrop.frustumCulled = false;
  stage.scene.add(backdrop);

  // ---- 书桌：木纹 + 窗格漏下来的月光 + 每件东西压出来的影子
  const deskU = {
    uShadows: { value: [] }, uFlick: glassU.uFlick, uCandle: { value: new THREE.Vector2() }, uWarm: { value: 1 },
    uMoonK: { value: 1 },
  };
  const shadowSpots = []; // x, z, 半径, 浓度（房间本地坐标）
  const deskMat = new THREE.MeshPhysicalMaterial({ map: wood, bumpMap: wood, bumpScale: 0.6, roughness: 0.62, color: 0x8a5236, clearcoat: 0.18, clearcoatRoughness: 0.45, envMap: envTex, envMapIntensity: 0.06, fog: false });
  const N_SPOT = 8;
  deskMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, deskU);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vD;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvD = vec2(position.x, -position.y);");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec2 vD; uniform vec4 uShadows[${N_SPOT}]; uniform float uFlick, uWarm, uMoonK; uniform vec2 uCandle;`)
      .replace(
        "#include <opaque_fragment>",
        /* glsl */ `
        {
          float occ = 1.0;
          for (int i = 0; i < ${N_SPOT}; i++) {
            float dd = length(vD - uShadows[i].xy) / uShadows[i].z;
            occ *= 1.0 - uShadows[i].w * (1.0 - smoothstep(0.75, 1.55, dd));
          }
          outgoingLight *= occ * vec3(0.95, 0.66, 0.48); // 直射的月光压一压，木头要暖
          // 窗格的月光：斜斜的四格，边缘是软的
          vec2 q = vD + vec2(9.0, 8.5);
          q = vec2(q.x * 0.86 + q.y * 0.5, -q.x * 0.5 + q.y * 0.86);
          q.x += q.y * 0.35;
          vec2 pane = abs(fract(q / vec2(7.4, 9.2) + 0.5) - 0.5) * vec2(7.4, 9.2);
          float lit = smoothstep(0.1, 1.0, pane.x) * smoothstep(0.1, 1.0, pane.y);
          vec2 bx = smoothstep(vec2(8.6, 10.4), vec2(6.6, 8.2), abs(q));
          outgoingLight += diffuseColor.rgb * vec3(0.24, 0.40, 0.80) * lit * bx.x * bx.y * 0.22 * occ * uMoonK;
          // 水晶球漏出来的暖光，和蜡烛脚下的一圈
          float rg = length(vD);
          outgoingLight += diffuseColor.rgb * vec3(1.0, 0.56, 0.24) * exp(-pow(max(rg - 7.2, 0.0) / 3.2, 2.0)) * 0.30 * uWarm * occ;
          // 越远越沉进房间的暗处
          float far = smoothstep(20.0, 62.0, rg);
          outgoingLight = mix(outgoingLight, vec3(0.0085, 0.0052, 0.0042), far);
        }
        #include <opaque_fragment>`
      );
  };
  const desk = new THREE.Mesh(new THREE.PlaneGeometry(180, 180), deskMat);
  wood.repeat.set(9, 9);
  desk.rotation.x = -Math.PI / 2;
  desk.position.y = DESK_Y;
  room.add(desk);
  shadowSpots.push([1.2, 1.0, 7.0, 0.86]);

  const put = (obj, x, z, ry = 0, y = 0) => { obj.position.set(x, DESK_Y + y, z); obj.rotation.y = ry; room.add(obj); return obj; };

  // ---- 蜡烛
  const flameU = { uTime: glassU.uTime };
  const flames = [], candleLights = [];
  const wax = new THREE.MeshPhysicalMaterial({ color: 0xefe0c4, roughness: 0.55, emissive: 0xff8a3a, emissiveIntensity: 0.0, clearcoat: 0.2 });
  function candle(x, z, r, h, seed) {
    const g = new THREE.Group();
    const m = wax.clone();
    // 靠近火苗的一段蜡被照透
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uFlick = glassU.uFlick;
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying float vY;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvY = position.y;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vY; uniform float uFlick;")
        .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>\ntotalEmissiveRadiance = vec3(1.0, 0.42, 0.12) * exp((vY - ${h.toFixed(2)}) * 0.75) * 0.5 * uFlick;`);
    };
    const pts = [[0, 0], [r * 0.97, 0], [r, 0.12], [r * 0.985, h - 0.35], [r * 0.95, h - 0.08], [r * 0.86, h], [r * 0.74, h - 0.1], [r * 0.4, h - 0.32], [0.01, h - 0.36]];
    g.add(new THREE.Mesh(new THREE.LatheGeometry(pts.map(([a, b]) => new THREE.Vector2(a, b)), 48), m));
    for (let i = 0; i < 6; i++) {
      const a = R(0, TAU), len = R(0.6, 2.2);
      const drip = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, len, 4, 8), m);
      drip.position.set(Math.cos(a) * r * 0.985, h - 0.25 - len / 2, Math.sin(a) * r * 0.985);
      g.add(drip);
    }
    const wick = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.55, 6), new THREE.MeshBasicMaterial({ color: 0x120a06 }));
    wick.position.y = h - 0.1;
    g.add(wick);
    const saucer = new THREE.Mesh(new THREE.LatheGeometry([[0, 0.02], [r * 1.55, 0.02], [r * 1.78, 0.28], [r * 1.72, 0.32], [r * 1.5, 0.12], [0, 0.12]].map(([a, b]) => new THREE.Vector2(a, b)), 48), brass);
    g.add(saucer);
    const flame = new THREE.Mesh(
      new THREE.PlaneGeometry(1.7, 2.9).translate(0, 0.95, 0),
      new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { ...flameU, uSeed: { value: seed } },
        vertexShader: /* glsl */ `
          varying vec2 vUv; uniform float uTime, uSeed;
          void main() {
            vUv = uv;
            // 始终面向镜头，但保持竖直
            vec3 c = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
            vec3 f = cameraPosition - c; f.y = 0.0; f = normalize(f);
            vec3 r = vec3(f.z, 0.0, -f.x);
            float sway = (sin(uTime * 1.7 + uSeed) * 0.10 + sin(uTime * 4.3 + uSeed * 2.0) * 0.05) * uv.y * uv.y;
            gl_Position = projectionMatrix * viewMatrix * vec4(c + r * (position.x + sway) + vec3(0.0, position.y, 0.0), 1.0);
          }`,
        fragmentShader: /* glsl */ `
          varying vec2 vUv; uniform float uTime, uSeed;
          void main() {
            vec2 p = vec2((vUv.x - 0.5) * 1.7, vUv.y * 2.9 - 0.5);
            float h = 1.45 + 0.10 * sin(uTime * 7.0 + uSeed) + 0.06 * sin(uTime * 13.0 + uSeed * 3.0);
            float t = p.y / h;
            float w = 0.27 * sqrt(clamp(t * 3.2, 0.0, 1.0)) * pow(clamp(1.0 - t, 0.0, 1.0), 0.62) * (t < 0.0 ? 0.0 : 1.0);
            float body = smoothstep(w + 0.02, w * 0.35, abs(p.x)) * step(0.001, w);
            vec3 col = mix(vec3(1.0, 0.40, 0.08), vec3(1.0, 0.86, 0.52), smoothstep(0.9, 0.15, t)) * body * 2.6;
            col *= smoothstep(-0.02, 0.22, t) * 0.75 + 0.25;
            col += vec3(0.10, 0.22, 0.85) * smoothstep(0.24, 0.0, length(p - vec2(0.0, 0.05))) * 0.7;
            col += vec3(1.0, 0.50, 0.16) * exp(-dot(p - vec2(0.0, 0.62), p - vec2(0.0, 0.62)) * 2.6) * 0.32;
            float edge = smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x) * smoothstep(0.0, 0.1, vUv.y) * smoothstep(1.0, 0.85, vUv.y);
            gl_FragColor = vec4(col * edge, 1.0);
          }`,
      })
    );
    flame.position.y = h + 0.12;
    flame.renderOrder = 15;
    flame.frustumCulled = false;
    g.add(flame);
    flames.push(flame);
    const L = new THREE.PointLight(0xff9a4a, 0, 60, 1.6);
    L.position.y = h + 1.1;
    g.add(L);
    candleLights.push(L);
    shadowSpots.push([x, z, r * 1.6, 0.55]);
    return put(g, x, z);
  }
  candle(-13.2, -3.5, 1.35, 7.4, 1);
  candle(-10.4, 3.6, 1.2, 4.2, 5);

  // 壁炉在身后：从镜头这边漫过来一层暖光，桌面的木纹和杯子才立得起来
  const hearth = new THREE.PointLight(0xff8a42, 0, 90, 1.5);
  hearth.position.set(17, 13, 25);
  room.add(hearth);

  // ---- 热可可
  let steam;
  {
    const g = new THREE.Group();
    const enamel = new THREE.MeshPhysicalMaterial({ color: 0x9c1a20, roughness: 0.3, clearcoat: 0.9, clearcoatRoughness: 0.12, envMap: envTex, envMapIntensity: 0.3, side: THREE.DoubleSide });
    const white = new THREE.MeshPhysicalMaterial({ color: 0xe9dfcd, roughness: 0.35, clearcoat: 0.8, envMap: envTex, envMapIntensity: 0.3 });
    const body = [[0, 0.05], [2.25, 0.05], [2.5, 0.3], [2.62, 1.2], [2.68, 4.6], [2.74, 5.5], [2.66, 5.62], [2.52, 5.5], [2.46, 4.4], [2.4, 1.2]];
    g.add(new THREE.Mesh(new THREE.LatheGeometry(body.map(([a, b]) => new THREE.Vector2(a, b)), 64), enamel));
    const handle = new THREE.Mesh(new THREE.TorusGeometry(1.35, 0.3, 14, 32, Math.PI * 1.15), enamel);
    handle.position.set(2.55, 2.9, 0); handle.rotation.z = -Math.PI * 0.575;
    g.add(handle);
    const cocoa = new THREE.Mesh(new THREE.CircleGeometry(2.48, 48).rotateX(-Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: 0x4a2412, roughness: 0.25, clearcoat: 0.6, envMap: envTex, envMapIntensity: 0.35 }));
    cocoa.position.y = 5.02;
    g.add(cocoa);
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4, rr = 0.45 + (i / 9) * 1.35;
      const mm = new THREE.Mesh(new RoundedBoxGeometry(0.82, 0.62, 0.82, 3, 0.2), white);
      mm.position.set(Math.cos(a) * rr, 5.14 + R(0, 0.16), Math.sin(a) * rr);
      mm.rotation.set(R(-0.3, 0.3), R(0, 3), R(-0.3, 0.3));
      g.add(mm);
    }
    // 杯身上一圈雪花
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU, f = new THREE.Group();
      for (let k = 0; k < 3; k++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.1, 0.05), white); b.rotation.z = (k * Math.PI) / 3; f.add(b); }
      f.position.set(Math.sin(a) * 2.67, 2.9 + (i % 2 ? 0.5 : -0.5), Math.cos(a) * 2.67);
      f.rotation.y = a;
      g.add(f);
    }
    // 拐杖糖
    const cane = new THREE.CatmullRomCurve3([[0, 0, 0], [0.2, 4, 0], [0.32, 6.4, 0], [0.75, 7.25, 0], [1.5, 7.2, 0], [1.8, 6.4, 0]].map((p) => new THREE.Vector3(...p)));
    const cm = new THREE.Mesh(new THREE.TubeGeometry(cane, 60, 0.23, 10), new THREE.MeshPhysicalMaterial({ map: caneTexture(), roughness: 0.25, clearcoat: 0.8, envMap: envTex, envMapIntensity: 0.3 }));
    cm.position.set(-1.2, 1.2, 0.5); cm.rotation.set(0.1, 0.5, 0.12);
    g.add(cm);
    put(g, 13.4, -4.6, -0.5);
    shadowSpots.push([13.4, -4.6, 2.9, 0.75]);
    // 热气
    const n = 40, seed = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) seed.set([(i + rand()) / n, rand(), rand()], i * 3);
    const sg = new THREE.BufferGeometry();
    sg.setAttribute("position", new THREE.BufferAttribute(seed, 3));
    steam = new THREE.Points(sg, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uTime: glassU.uTime, uScale: { value: 1 } },
      vertexShader: /* glsl */ `
        uniform float uTime, uScale; varying float vA;
        void main() {
          float age = fract(uTime * 0.11 + position.x);
          vec3 p = vec3((position.y - 0.5) * 2.4, age * 7.0, (position.z - 0.5) * 2.4);
          p.x += sin(age * 5.0 + position.y * 6.0 + uTime * 0.4) * 0.8 * age;
          p.z += cos(age * 4.0 + position.z * 6.0) * 0.6 * age;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = (1.4 + age * 3.6) * uScale / -mv.z;
          gl_Position = projectionMatrix * mv;
          vA = 0.05 * smoothstep(0.0, 0.15, age) * (1.0 - age);
        }`,
      fragmentShader: "varying float vA; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(0.85, 0.78, 0.74, max(0.0, exp(-d * d * 3.0) - 0.05) * vA); }",
    }));
    steam.frustumCulled = false; steam.renderOrder = 16;
    put(steam, 13.4, -4.6, 0, 5.3);
    const setScale = (w, h, pr) => { steam.material.uniforms.uScale.value = (h * pr * 0.5) / Math.tan((stage.camera.fov * Math.PI) / 360); };
    stage.onResize(setScale);
    setScale(window.innerWidth, window.innerHeight, stage.pixelRatio);
  }

  // ---- 信
  const envelope = new THREE.Group();
  let seal;
  {
    const paper = new THREE.MeshStandardMaterial({ map: envelopeTexture(), roughness: 0.85 });
    const side = new THREE.MeshStandardMaterial({ color: 0xe6d9bd, roughness: 0.9 });
    const w = 7.2, d = 4.9;
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, 0.14, d), [side, side, paper, side, side, side]);
    b.position.y = 0.1;
    envelope.add(b);
    const waxMat = new THREE.MeshPhysicalMaterial({ color: 0xa3141f, roughness: 0.34, clearcoat: 0.6, clearcoatRoughness: 0.3, envMap: envTex, envMapIntensity: 0.4 });
    seal = new THREE.Group();
    const shape = new THREE.Shape();
    for (let i = 0; i <= 40; i++) { const a = (i / 40) * TAU, r = 0.62 * (1 + 0.07 * Math.sin(a * 5 + 1) + 0.05 * Math.sin(a * 8)); shape[i ? "lineTo" : "moveTo"](Math.cos(a) * r, Math.sin(a) * r); }
    const disc = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.07, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.08, bevelSegments: 4 }).rotateX(-Math.PI / 2), waxMat);
    const star = new THREE.Shape();
    for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.15 : 0.36, a = (i / 10) * TAU + Math.PI / 2; star[i ? "lineTo" : "moveTo"](Math.cos(a) * r, Math.sin(a) * r); }
    star.closePath();
    const st = new THREE.Mesh(new THREE.ExtrudeGeometry(star, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.02, bevelSegments: 2 }).rotateX(-Math.PI / 2), waxMat);
    st.position.y = 0.1;
    seal.add(disc, st);
    seal.position.set(0, 0.22, 0.35);
    envelope.add(seal);
    envelope.userData.pick = b;
    envelope.traverse((o) => { o.userData.envelope = true; });
    put(envelope, 11.0, 5.4, -0.22, 0.02);
    const spot = shadowSpots.push([11.1, 5.5, 3.6, 0.42]) - 1;
    // 竖屏看不到两边，信就放到水晶球正前方
    const layout = () => {
      const tall = window.innerWidth < window.innerHeight * 0.95, x = tall ? 1.2 : 11.0, z = tall ? 12.6 : 5.4;
      envelope.position.x = x; envelope.position.z = z;
      envelope.rotation.y = tall ? 0.1 : -0.22;
      deskU.uShadows.value[spot]?.set(x + 0.1, z + 0.1, 3.6, 0.42);
      shadowSpots[spot] = [x + 0.1, z + 0.1, 3.6, 0.42];
    };
    layout();
    stage.onResize(layout);
  }

  // ---- 松枝、松果、几颗散落的彩球
  {
    const src = tree.twigMeshes[0].geometry;
    const geo = new THREE.BufferGeometry();
    for (const k of ["position", "normal", "color"]) geo.setAttribute(k, src.attributes[k]);
    geo.setIndex(src.index);
    const list = [];
    const spray = (x, z, ang, len, n) => {
      for (let i = 0; i < n; i++) {
        const f = i / (n - 1), px = x + Math.cos(ang) * len * f, pz = z + Math.sin(ang) * len * f;
        for (const sg of [-1, 1]) list.push([px, 0.35 + 0.35 * Math.sin(f * 3), pz, ang + sg * (0.75 - f * 0.25) + R(-0.1, 0.1), lerp(15, 10, f) * R(0.85, 1.1), R(0.02, 0.25)]);
      }
      list.push([x + Math.cos(ang) * len, 0.5, z + Math.sin(ang) * len, ang, 12, 0.1]);
    };
    spray(-15.5, 9.2, -0.18, 7.0, 8);
    spray(-15.0, 10.6, 0.35, 5.2, 6);
    spray(18.6, 8.6, 3.6, 4.6, 6);
    const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65 }), list.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color(), up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3();
    list.forEach(([x, y, z, a, s, lift], i) => {
      q.setFromUnitVectors(up, dir.set(Math.cos(a), lift, Math.sin(a)).normalize());
      mesh.setMatrixAt(i, m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s, s, s)));
      mesh.setColorAt(i, c.setHSL(0.36 + R(-0.03, 0.03), 0.5, 0.2 + R(-0.03, 0.05)));
    });
    mesh.frustumCulled = false;
    put(mesh, 0, 0);
    shadowSpots.push([-12.6, 9.4, 3.6, 0.5], [16.8, 7.6, 2.4, 0.4]);

    const ballG = new THREE.SphereGeometry(1, 40, 28);
    for (const [x, z, r, color, rough] of [[-9.3, 8.0, 0.95, 0xb0101c, 0.12], [-7.5, 9.7, 0.7, 0xd9a334, 0.35], [16.4, 3.4, 0.85, 0xd9a334, 0.14]]) {
      const b = new THREE.Mesh(ballG, new THREE.MeshPhysicalMaterial({ color, metalness: 0.9, roughness: rough, clearcoat: 0.7, envMap: envTex, envMapIntensity: 0.45 }));
      b.scale.setScalar(r);
      put(b, x, z, 0, r);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.24, 14), brass);
      cap.position.set(0.55, 0.9, 0.1); cap.rotation.z = -0.55; b.add(cap);
    }
    // 松果：一圈圈鳞片
    const cone = (x, z, s, ry) => {
      const scale = new THREE.SphereGeometry(0.26, 8, 6).scale(1, 0.35, 1.25);
      const N = 74, im = new THREE.InstancedMesh(scale, new THREE.MeshStandardMaterial({ color: 0x6b4327, roughness: 0.8 }), N);
      for (let i = 0; i < N; i++) {
        const f = i / N, a = i * 2.39996, r = 0.72 * Math.sin(Math.PI * (0.16 + 0.8 * f)) + 0.05, o = new THREE.Object3D();
        o.position.set(Math.cos(a) * r, f * 2.0, Math.sin(a) * r);
        o.rotation.set(0, Math.PI / 2 - a, 0); o.rotateX(-0.5 + f * -0.6);
        o.scale.setScalar(lerp(1.15, 0.6, f));
        o.updateMatrix(); im.setMatrixAt(i, o.matrix);
        im.setColorAt(i, c.setHex(0x6b4327).multiplyScalar(R(0.7, 1.4)));
      }
      const g = new THREE.Group();
      im.rotation.z = Math.PI / 2 - 0.12; im.position.y = 0.75;
      g.add(im); g.scale.setScalar(s);
      put(g, x, z, ry);
    };
    cone(-11.6, 11.2, 0.95, 0.6);
    cone(18.6, 4.6, 0.85, 2.2);
  }

  // ---- 桌上一串小灯，离得远的已经虚成了光斑
  const fairy = [];
  {
    const tex = radialTexture(128, [[0, "rgba(255,255,255,.95)"], [0.32, "rgba(255,255,255,.5)"], [0.62, "rgba(255,255,255,.34)"], [0.78, "rgba(255,255,255,.3)"], [0.86, "rgba(255,255,255,.05)"], [1, "rgba(255,255,255,0)"]]);
    const cols = [0xffb45a, 0xffc98a, 0xff7a4a, 0xffb45a, 0xffd9a0];
    const curve = new THREE.CatmullRomCurve3([[-34, -20], [-25, -15], [-17, -19], [-8, -15], [2, -19], [11, -15], [20, -18], [29, -13], [38, -18]].map(([x, z]) => new THREE.Vector3(x, 0.4, z)));
    for (let i = 0; i < 26; i++) {
      const p = curve.getPoint(i / 25), s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: new THREE.Color(cols[i % cols.length]).multiplyScalar(1.1), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.5 }));
      s.scale.setScalar(R(1.3, 2.1));
      s.renderOrder = 14;
      put(s, p.x + R(-0.5, 0.5), p.z + R(-0.7, 0.7), 0, 0.8);
      fairy.push({ s, ph: R(0, 6) });
    }
  }

  while (shadowSpots.length < N_SPOT) shadowSpots.push([999, 999, 1, 0]);
  deskU.uShadows.value = shadowSpots.slice(0, N_SPOT).map((a) => new THREE.Vector4(...a));
  room.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) m.fog = false; });
  globe.traverse((o) => { if (o.material && o !== glass) o.material.fog = false; });

  // ================================================================ 每帧
  const box = new THREE.Vector3();
  function update(elapsed, dt, { treeLight = 0 } = {}) {
    const out = W.uOut.value > 0.5;
    room.visible = backdrop.visible = globe.visible = out;
    glassU.uTime.value = elapsed;
    if (!out) { for (const L of candleLights) L.intensity = 0; hearth.intensity = 0; return; }
    const k = W.uR.value / GLOBE_R;
    glass.position.copy(GLOBE_C).multiplyScalar(k);
    glass.scale.setScalar(W.uR.value);
    // 玻璃还没缩到位的时候，底座和整个房间按同样的比例放大：
    // 看起来就是镜头贴着玻璃出来，再一路退到椅子上，中间什么都不会穿帮
    base.scale.setScalar(k); base.position.y = (1 - k) * 0.14; // 放大时略沉一点，从里面看不到那圈边
    room.scale.setScalar(k);
    const fl = 1 + 0.07 * Math.sin(elapsed * 6.1) + 0.05 * Math.sin(elapsed * 11.7 + 1) + 0.04 * Math.sin(elapsed * 17.3 + 2);
    glassU.uFlick.value = fl;
    const g = smoothstep(0.72, 1, W.uG.value);
    candleLights.forEach((L, i) => { L.intensity = (i ? 38 : 62) * fl * g; L.distance = 60 * k; });
    hearth.intensity = 560 * (1 + (fl - 1) * 1.6) * g; hearth.distance = 90 * k;
    deskU.uWarm.value = 0.35 + treeLight;
    deskU.uMoonK.value = 1.15 - 0.55 * (1 - stage.sky.uniforms.uMoon.value);
    for (const f of fairy) f.s.material.opacity = 0.36 + 0.14 * Math.sin(elapsed * 0.9 + f.ph);
    seal.scale.setScalar(1 + 0.03 * Math.sin(elapsed * 2.4));
    envelope.position.y = DESK_Y + 0.02 + envelope.userData.hover * 0.35;
    envelope.rotation.x = -envelope.userData.hover * 0.05;
  }
  envelope.userData.hover = 0;

  const pickEnvelope = (ray) => W.uOut.value > 0.5 && ray.intersectObject(envelope, true).length > 0;
  const pickGlass = (ray) => W.uOut.value > 0.5 && ray.ray.distanceSqToPoint(GLOBE_C) < GLOBE_R * GLOBE_R;
  const envelopeAt = () => envelope.getWorldPosition(box);

  return { room, globe, glass, envelope, update, pickEnvelope, pickGlass, envelopeAt };
}

// ==================================================================== 画贴图
/** 房间的全景：画得很虚，像大光圈镜头里的背景。横轴是方位，纵轴是仰角。 */
function paintRoom() {
  const Wd = 4096, H = Wd / 2, rand = mulberry32(55);
  const c = document.createElement("canvas");
  c.width = Wd; c.height = H;
  const g = c.getContext("2d");
  const deg = Wd / 360;
  // 正对镜头的方位（书桌那一头）对应的横坐标；rx 往右为正
  const cx = ((Math.atan2(-Math.sin(HOME_ANG), -Math.cos(HOME_ANG)) / (Math.PI * 2) + 0.5) % 1) * Wd;
  const small = document.createElement("canvas");
  small.width = Wd / 16; small.height = H / 16; // 大块面先画在小画布上再放大，天然就是虚的
  const s = small.getContext("2d");
  const X = (rx) => cx - rx * deg, Y = (el) => H / 2 - el * deg;
  const wrap = (ctx, k, fn) => { for (const o of [-Wd, 0, Wd]) { ctx.save(); ctx.scale(k, k); ctx.translate(o, 0); fn(ctx); ctx.restore(); } };
  const rect = (ctx, rx0, rx1, e0, e1) => ctx.fillRect(X(rx1), Y(e1), (rx1 - rx0) * deg, (e1 - e0) * deg);

  wrap(s, 1 / 16, (q) => {
    const wall = q.createLinearGradient(0, 0, 0, H);
    wall.addColorStop(0, "#0a0605"); wall.addColorStop(0.35, "#1d110b"); wall.addColorStop(0.5, "#22140d"); wall.addColorStop(0.56, "#0c0705"); wall.addColorStop(1, "#050302");
    q.fillStyle = wall; q.fillRect(-2, 0, Wd + 4, H);
    // 左边的窗：外面是下着雪的夜
    const night = q.createLinearGradient(0, Y(34), 0, Y(-6));
    night.addColorStop(0, "#081634"); night.addColorStop(0.6, "#173462"); night.addColorStop(0.85, "#345d92"); night.addColorStop(1, "#5a80ad");
    q.fillStyle = night; rect(q, -33, -9, -5, 33);
    q.fillStyle = "#17100c";
    for (const x of [-33.8, -21.6, -9.6]) rect(q, x, x + 1.4, -6, 34);
    for (const e of [-6, 7, 20, 33]) rect(q, -34, -8, e, e + 1.3);
    // 窗帘
    for (const [a, b] of [[-43, -33.5], [-9, -1.5]]) {
      const cur = q.createLinearGradient(X(b), 0, X(a), 0);
      for (let i = 0; i <= 8; i++) cur.addColorStop(i / 8, i % 2 ? "#4a1213" : "#22080a");
      q.fillStyle = cur; rect(q, a, b, -12, 40);
    }
    // 右边的书架
    q.fillStyle = "#120a07"; rect(q, 10, 40, -10, 36);
    const books = ["#5a2320", "#2c3f4e", "#6a4a24", "#28402f", "#4c3a5a", "#7a5a34", "#3a1c1c"];
    for (const base of [-7, 4, 15, 26]) {
      let x = 11.5;
      while (x < 38) { const w = 0.9 + rand() * 1.5, h = 5.5 + rand() * 3; if (rand() > 0.12) { q.fillStyle = books[Math.floor(rand() * books.length)]; rect(q, x, x + w, base, base + h); } x += w + 0.15; }
      q.fillStyle = "#2a1a10"; rect(q, 10, 40, base - 1.2, base);
    }
    // 台灯
    const lamp = q.createRadialGradient(X(52), Y(12), 0, X(52), Y(12), 24 * deg);
    lamp.addColorStop(0, "rgba(255,196,120,.95)"); lamp.addColorStop(0.16, "rgba(255,160,80,.55)"); lamp.addColorStop(1, "rgba(255,130,50,0)");
    q.fillStyle = lamp; rect(q, 26, 78, -14, 38);
    // 身后的壁炉：正面看不到，但会映在玻璃上
    const fire = q.createRadialGradient(X(168), Y(-4), 0, X(168), Y(-4), 30 * deg);
    fire.addColorStop(0, "rgba(255,190,100,1)"); fire.addColorStop(0.2, "rgba(255,120,40,.9)"); fire.addColorStop(0.5, "rgba(190,60,16,.35)"); fire.addColorStop(1, "rgba(120,30,8,0)");
    q.fillStyle = fire; rect(q, 138, 198, -30, 24);
    q.fillStyle = "#1a0f0a"; rect(q, 146, 190, 9, 12);
    // 身后另一扇小窗
    q.fillStyle = "#4a74b0"; rect(q, -128, -112, 0, 26);
    q.fillStyle = "#17100c"; rect(q, -121, -119.6, 0, 26); rect(q, -128, -112, 12, 13.4);
  });
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
  g.drawImage(small, 0, 0, Wd, H);
  // 桌沿以下沉进暗处，和书桌远端的颜色接上
  const sink = g.createLinearGradient(0, Y(4), 0, Y(-5.2));
  sink.addColorStop(0, "rgba(24,16,13,0)"); sink.addColorStop(1, "rgba(24,16,13,1)");
  g.fillStyle = sink; g.fillRect(0, Y(4), Wd, H);

  // 光斑：边缘比中间亮一点，像镜头里的虚焦灯珠
  const bokeh = (rx, el, r, color, a) => wrap(g, 1, (q) => {
    const x = X(rx), y = Y(el), rr = r * deg;
    const gr = q.createRadialGradient(x, y, 0, x, y, rr);
    const soft = r < 0.7; // 小光斑只占几个像素，画成实边会变成多边形
    gr.addColorStop(0, `rgba(${color},${a * (soft ? 1 : 0.62)})`); gr.addColorStop(soft ? 0.4 : 0.72, `rgba(${color},${a * 0.72})`); if (!soft) gr.addColorStop(0.84, `rgba(${color},${a})`); gr.addColorStop(1, `rgba(${color},0)`);
    q.fillStyle = gr; q.beginPath(); q.arc(x, y, rr, 0, TAU); q.fill();
  });
  g.globalCompositeOperation = "lighter";
  const warm = ["255,184,96", "255,150,66", "255,206,140", "255,104,64", "120,214,140", "110,170,255"];
  // 挂在窗和书架上方的灯串
  for (let i = 0; i < 34; i++) {
    const rx = -46 + i * 2.75 + (rand() - 0.5), sag = Math.abs(Math.sin((i / 34) * Math.PI * 3));
    bokeh(rx, 6.5 - sag * 6.5 + (rand() - 0.5), 0.75 + rand() * 0.55, warm[Math.floor(Math.pow(rand(), 1.6) * warm.length)], 0.5 + rand() * 0.3);
  }
  // 房间里零散的几点
  for (let i = 0; i < 26; i++) bokeh(-180 + rand() * 360, -4 + rand() * 30, 0.6 + rand() * 1.1, warm[Math.floor(rand() * 4)], 0.12 + rand() * 0.25);
  // 窗外的雪
  for (let i = 0; i < 46; i++) bokeh(-32 + rand() * 22, -4 + rand() * 36, 0.25 + rand() * 0.4, "200,220,255", 0.16 + rand() * 0.2);
  g.globalCompositeOperation = "source-over";

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  return t;
}

function woodTexture(dark) {
  const N = 1024, c = document.createElement("canvas"), rand = mulberry32(dark ? 8 : 21);
  c.width = c.height = N;
  const g = c.getContext("2d");
  g.fillStyle = dark ? "#4a2a1a" : "#7a4c30";
  g.fillRect(0, 0, N, N);
  const planks = dark ? 1 : 4, pw = N / planks;
  for (let p = 0; p < planks; p++) {
    g.save();
    g.beginPath(); g.rect(0, p * pw, N, pw); g.clip();
    g.fillStyle = `rgba(${rand() > 0.5 ? "20,8,2" : "255,190,130"},${0.04 + rand() * 0.1})`;
    g.fillRect(0, p * pw, N, pw);
    for (let i = 0; i < 230; i++) {
      const y = p * pw + rand() * pw, amp = 3 + rand() * 9, ph = rand() * 6;
      g.strokeStyle = rand() > 0.35 ? `rgba(28,12,5,${0.05 + rand() * 0.16})` : `rgba(230,160,105,${0.03 + rand() * 0.08})`;
      g.lineWidth = 0.6 + rand() * 2.2;
      g.beginPath();
      for (let x = 0; x <= N; x += 32) { const yy = y + Math.sin((x / N) * TAU + ph) * amp + Math.sin((x / N) * TAU * 3 + ph * 2) * amp * 0.25; x ? g.lineTo(x, yy) : g.moveTo(x, yy); }
      g.stroke();
    }
    if (!dark) { g.fillStyle = "rgba(10,4,2,.75)"; g.fillRect(0, p * pw, N, 2.5); }
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (dark) { t.rotation = Math.PI / 2; t.repeat.set(1, 6); }
  return t;
}

function plateTexture() {
  const c = document.createElement("canvas");
  c.width = 1536; c.height = 256;
  const g = c.getContext("2d");
  const base = g.createLinearGradient(0, 0, 1536, 256);
  base.addColorStop(0, "#b98a3a"); base.addColorStop(0.45, "#e3bd6c"); base.addColorStop(1, "#a9792d");
  g.fillStyle = base; g.fillRect(0, 0, 1536, 256);
  const rand = mulberry32(2);
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${rand() > 0.5 ? "255,240,200" : "70,40,10"},${rand() * 0.05})`; g.fillRect(0, rand() * 256, 1536, 1); }
  g.strokeStyle = "rgba(60,34,8,.85)"; g.lineWidth = 4; g.strokeRect(20, 20, 1496, 216);
  g.lineWidth = 1.5; g.strokeRect(30, 30, 1476, 196);
  g.textAlign = "center"; g.textBaseline = "middle";
  const text = (str, y, font, sp) => {
    g.font = font; if ("letterSpacing" in g) g.letterSpacing = sp;
    g.fillStyle = "rgba(255,244,214,.55)"; g.fillText(str, 768, y + 3);
    g.fillStyle = "#3d2307"; g.fillText(str, 768, y);
  };
  text("MERRY CHRISTMAS", 108, '600 86px "Cinzel","Trajan Pro","Palatino Linotype","Book Antiqua",Georgia,serif', "14px");
  text(`· ${new Date().getFullYear()} ·`, 190, '500 44px "Palatino Linotype","Book Antiqua",Georgia,serif', "10px");
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function envelopeTexture() {
  const c = document.createElement("canvas");
  c.width = 1024; c.height = 697;
  const g = c.getContext("2d"), w = 1024, h = 697, rand = mulberry32(17);
  g.fillStyle = "#eadfc6"; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 5000; i++) { g.fillStyle = `rgba(${rand() > 0.5 ? "255,255,255" : "120,90,50"},${rand() * 0.07})`; g.fillRect(rand() * w, rand() * h, 1 + rand() * 3, 1); }
  // 封口的折线
  const line = (pts, a) => { g.strokeStyle = `rgba(90,62,30,${a})`; g.lineWidth = 3; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); };
  const flap = g.createLinearGradient(0, 0, 0, h * 0.6);
  flap.addColorStop(0, "rgba(255,250,235,.5)"); flap.addColorStop(1, "rgba(200,176,132,.35)");
  g.fillStyle = flap; g.beginPath(); g.moveTo(0, 0); g.lineTo(w / 2, h * 0.6); g.lineTo(w, 0); g.fill();
  line([[0, h], [w * 0.42, h * 0.5]], 0.28); line([[w, h], [w * 0.58, h * 0.5]], 0.28);
  g.shadowColor = "rgba(70,40,10,.5)"; g.shadowBlur = 12; g.shadowOffsetY = 5;
  line([[0, 2], [w / 2, h * 0.6], [w, 2]], 0.5);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function caneTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  g.fillStyle = "#f6f0e8"; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = "#c01722"; g.lineWidth = 34;
  for (const o of [-128, 0, 128]) { g.beginPath(); g.moveTo(o - 20, 148); g.lineTo(o + 148, -20); g.stroke(); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(13, 1);
  return t;
}
