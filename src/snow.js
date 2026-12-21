import * as THREE from "three";
import { mulberry32, W } from "./util.js";

/* 飘雪：一万多片雪花全在顶点着色器里运动（下落、左右飘、被风带走、出界后绕回），CPU 每帧只更新几个数。 */
const MAX = 15000;
const BOX = new THREE.Vector3(30, 15, 30);
const WHITE = new THREE.Color(0xffffff);

export function createSnow(stage) {
  const rand = mulberry32(31);
  const pos = new Float32Array(MAX * 3), seed = new Float32Array(MAX * 4);
  for (let i = 0; i < MAX; i++) {
    pos.set([rand() * BOX.x, rand() * BOX.y, rand() * BOX.z], i * 3);
    seed.set([rand(), rand(), rand(), i / MAX], i * 4);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 4));

  const U = {
    uTime: { value: 0 },
    uFall: { value: 0 }, // 累计下落距离（对速度积分，改速度时雪花不会跳）
    uDrift: { value: new THREE.Vector2() }, // 累计被风吹走的距离
    uAmount: { value: 0.4 },
    uScale: { value: 1 },
    uBox: { value: BOX },
    uGust: { value: 0.2 },
    uTint: { value: new THREE.Color(0xffffff) },
    ...W,
  };
  const points = new THREE.Points(
    geo,
    new THREE.ShaderMaterial({
      uniforms: U,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        attribute vec4 aSeed;
        uniform float uTime, uFall, uAmount, uScale, uGust, uR, uG;
        uniform vec3 uC;
        uniform vec2 uDrift;
        uniform vec3 uBox;
        varying float vAlpha;
        void main() {
          vec3 p = position;
          float speed = 0.65 + aSeed.x * 0.7;
          p.y -= uFall * speed;
          p.xz += uDrift * (0.75 + aSeed.y * 0.5);
          // 每片雪花自己的左右飘摆 + 阵风
          float ph = aSeed.z * 6.2831;
          p.x += sin(uTime * (0.5 + aSeed.y) + ph) * (0.16 + uGust * 0.5);
          p.z += cos(uTime * (0.4 + aSeed.x * 0.8) + ph * 1.7) * (0.16 + uGust * 0.5);
          p = mod(p, uBox) - vec3(uBox.x * 0.5, 0.6, uBox.z * 0.5);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float size = mix(0.022, 0.058, aSeed.x * aSeed.x);
          size *= mix(1.0, 1.35, uG);
          float px = size * uScale / max(-mv.z, 0.2);
          gl_PointSize = clamp(px, 1.2, 46.0);
          // 贴脸的大雪花虚一点（像失焦），上下边界淡入淡出
          vAlpha = 0.92 * (1.0 - smoothstep(10.0, 46.0, px)) * smoothstep(-0.6, 0.6, p.y) * (1.0 - smoothstep(uBox.y - 2.5, uBox.y - 0.6, p.y));
          // 玻璃缩回来以后，只剩球里的雪；球里空间小，多放一些才看得见
          if (aSeed.w > mix(uAmount, max(uAmount, 0.0) * 2.4, uG) || distance(p, uC) > uR - 0.12 || p.y < 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uTint;
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = (1.0 - smoothstep(0.25, 1.0, d)) * vAlpha;
          if (a < 0.01) discard;
          gl_FragColor = vec4(uTint, a);
        }`,
    })
  );
  points.frustumCulled = false;
  points.renderOrder = 8;

  const setScale = (w, h, pr) => { U.uScale.value = (h * pr * 0.5) / Math.tan((stage.camera.fov * Math.PI) / 360); };
  stage.onResize(setScale);
  setScale(window.innerWidth, window.innerHeight, stage.pixelRatio);

  const state = { amount: 0.4, wind: 0.2, shown: 0.4 };
  const windDir = new THREE.Vector2(0.86, 0.5);

  function update(elapsed, dt) {
    // 雪量缓缓过渡，开关下雪时不会一下子出现或消失
    state.shown += (state.amount - state.shown) * (1 - Math.exp(-dt * 1.6));
    U.uAmount.value = Math.pow(state.shown, 1.35);
    U.uTime.value = elapsed;
    const gust = state.wind * (0.75 + 0.25 * Math.sin(elapsed * 0.37) + 0.15 * Math.sin(elapsed * 1.13));
    U.uFall.value += dt * (0.55 + state.shown * 0.45 + state.wind * 0.5);
    U.uDrift.value.addScaledVector(windDir, dt * gust * 3.2);
    U.uGust.value = state.wind;
    // 雪花的颜色跟着天色走，深夜偏冷、亮灯后也不会死白
    U.uTint.value.copy(stage.scene.fog.color).lerp(WHITE, 0.82);
  }

  return { points, state, update, windDir };
}
