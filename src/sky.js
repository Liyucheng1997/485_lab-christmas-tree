import * as THREE from "three";
import { W, GLSL_NOISE } from "./util.js";

/* 夜空：渐变、星星、月亮、远山和极光，画在「玻璃」的内壁上。
 * 镜头在里面时它就是天；镜头退出去以后，它是水晶球的后壁，边缘会折进一点房间的光。 */

export const MOON_DIR = new THREE.Vector3(-0.6, 0.178, -0.72).normalize();

export function createSky() {
  const uniforms = {
    ...W,
    uTop: { value: new THREE.Color() },
    uMid: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uStars: { value: 1 },
    uMoon: { value: 1 },
    uMoonDir: { value: MOON_DIR },
    uAurora: { value: 0 },
    uHaze: { value: 0 }, // 雪雾有多浓：浓了远山就看不见了
    uTime: { value: 0 },
    tRoom: { value: null },
  };
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(1, 96, 64),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      fog: false,
      uniforms,
      vertexShader: /* glsl */ `
        varying vec3 vDir; varying vec3 vP; varying vec3 vNw;
        uniform float uR;
        void main() {
          // 方向从雪地上量，不从球心量：罩子有 400 大时没区别，缩成水晶球后地平线才会落在雪地边上
          vDir = position * uR + vec3(0.0, uR * 0.359375 - 0.55, 0.0);
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vP = wp.xyz;
          vNw = mat3(modelMatrix) * position;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */ `
        #define PI 3.14159265
        varying vec3 vDir; varying vec3 vP; varying vec3 vNw;
        uniform vec3 uTop, uMid, uHorizon, uMoonDir;
        uniform float uStars, uMoon, uTime, uAurora, uOut, uHaze;
        uniform sampler2D tRoom;
        ${GLSL_NOISE}
        float h31(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }

        float starLayer(vec3 d, float n, float cut) {
          vec3 p = d * n, ip = floor(p);
          float r = h31(ip);
          if (r < cut) return 0.0;
          vec3 c = 0.3 + 0.4 * vec3(fract(r * 917.0), fract(r * 5113.0), fract(r * 7919.0));
          float s = 1.0 - smoothstep(0.02, 0.32, length(fract(p) - c));
          float tw = 0.7 + 0.3 * sin(uTime * (0.8 + fract(r * 331.0) * 3.0) + r * 900.0);
          return s * s * tw * (0.35 + 1.9 * pow(fract(r * 7177.0), 3.0));
        }

        // 极光：几道绕着天走的光幕。下沿锐利、往上拖出长长的光丝，左右缓慢地游
        vec3 aurora(vec3 d) {
          vec2 q = normalize(d.xz);
          vec3 sum = vec3(0.0);
          for (int i = 0; i < 3; i++) {
            float fi = float(i);
            vec2 o = vec2(fi * 7.3, fi * 3.1);
            float slow = uTime * (0.018 + fi * 0.006);
            float bend = fbm(q * 1.7 + o + slow);
            float base = 0.045 + fi * 0.075 + (bend - 0.5) * 0.34;
            float h = d.y - base;
            float warp = vnoise(q * 5.0 + o - slow * 2.0) * 1.6;
            float rays = vnoise(q * 26.0 + warp * 3.0 + o + vec2(uTime * 0.10, 0.0));
            rays = mix(rays, vnoise(q * 74.0 + warp * 6.0 - vec2(0.0, uTime * 0.16)), 0.35);
            float body = smoothstep(-0.012, 0.022, h) * exp(-max(h, 0.0) * mix(13.0, 5.0, rays));
            float area = smoothstep(0.32, 0.68, vnoise(q * 1.5 - o + slow * 1.6 + 2.0));
            vec3 c = mix(vec3(0.10, 1.0, 0.52), vec3(0.16, 0.62, 0.95), smoothstep(0.02, 0.18, h));
            c = mix(c, vec3(0.72, 0.24, 0.92), smoothstep(0.10, 0.42, h));
            sum += c * body * (0.18 + 1.15 * rays * rays) * area * (1.0 - fi * 0.22);
          }
          return sum;
        }

        vec3 room(vec3 d) {
          vec3 c = texture2D(tRoom, vec2(atan(d.x, d.z) / (2.0 * PI) + 0.5, asin(clamp(d.y, -1.0, 1.0)) / PI + 0.5)).rgb;
          return c * (1.0 + 2.2 * c);
        }

        void main() {
          vec3 d = normalize(vDir);
          float h = max(d.y, 0.0);
          vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.2, h));
          col = mix(col, uTop, smoothstep(0.12, 0.7, h));

          // 星星 + 一条淡淡的银河
          float bd = dot(d, normalize(vec3(0.55, 0.5, -0.67))), band = exp(-bd * bd * 9.0);
          float up = smoothstep(0.03, 0.22, d.y);
          float st = starLayer(d, 150.0, 0.9965) * 1.25 + starLayer(d, 260.0, 0.9945 - band * 0.006) * 0.55;
          col += vec3(0.82, 0.9, 1.0) * st * uStars * up;
          col += vec3(0.16, 0.19, 0.34) * band * uStars * up * 0.28 * fbm(d.xz * 5.0 + d.y * 3.0);

          vec3 au = aurora(d) * uAurora * smoothstep(-0.02, 0.05, d.y);
          col += au * (0.62 - 0.4 * dot(col, vec3(0.33)));

          // 月亮：带一点环形山的灰斑
          float md = max(dot(d, uMoonDir), 0.0);
          vec3 mx = normalize(cross(vec3(0, 1, 0), uMoonDir)), my = cross(uMoonDir, mx);
          vec2 mp = vec2(dot(d, mx), dot(d, my)) / 0.046;
          float disc = (1.0 - smoothstep(0.965, 1.0, length(mp))) * step(0.5, md);
          float maria = fbm(mp * 1.6 + 4.0);
          vec3 moonCol = vec3(0.80, 0.75, 0.64) * (0.52 + 0.55 * smoothstep(0.32, 0.62, maria)) * (0.8 + 0.2 * sqrt(max(0.0, 1.0 - dot(mp, mp))));
          col = mix(col, moonCol, disc * min(1.0, uMoon * 1.1));
          float halo = pow(md, 700.0) * 0.16 + pow(md, 70.0) * 0.09 + pow(md, 9.0) * 0.035;
          col += halo * vec3(0.55, 0.68, 1.0) * uMoon * (1.0 - disc);

          // 远山：两层，朝月亮的坡面亮一点，山顶有雪
          vec2 q = normalize(d.xz);
          for (int i = 0; i < 2; i++) {
            float fi = float(i);
            float n = fbm(q * (3.0 + fi * 2.2) + 11.0 + fi * 5.0);
            float ridge = abs(vnoise(q * (13.0 + fi * 7.0) + 3.0) - 0.5);
            float top = mix(0.135, 0.075, fi) * n * 1.35 + 0.022 * (0.5 - ridge) - 0.012;
            float mk = 1.0 - smoothstep(top - 0.0016, top + 0.0016, d.y);
            float facing = 0.5 + 0.5 * dot(q, normalize(uMoonDir.xz));
            // 山顶雪厚，往下渐渐露出石头
            float ff = 34.0 + fi * 22.0, rel = clamp(d.y / max(top, 0.001), 0.0, 1.0);
            float rough = fbm(q * ff + vec2(d.y * ff * 0.9, -d.y * ff * 1.3));
            float side = vnoise(q * ff * 0.45 + d.y * ff * 0.8); // 迎着月光的坡和背光的坡
            float snowy = smoothstep(-0.05, 0.22, rough - 0.72 + rel * 0.52) * (0.35 + 0.65 * smoothstep(0.3, 0.7, side));
            vec3 rock = mix(uHorizon, uMid, 0.6) * mix(0.62, 0.42, fi);
            vec3 mc = rock + vec3(0.26, 0.35, 0.58) * snowy * (0.10 + 0.22 * facing * uMoon);
            mc += au * 0.12;
            mc = mix(mc, uHorizon, 0.55 * (1.0 - smoothstep(0.0, 0.06, d.y)));
            col = mix(col, mc, mk * (1.0 - uHaze));
          }

          // 从外面看：越靠近轮廓，玻璃越厚，折进来的房间越多
          if (uOut > 0.5) {
            vec3 V = normalize(vP - cameraPosition), N = normalize(vNw);
            float g = 1.0 - abs(dot(V, N));
            vec3 bent = refract(V, -N, 0.72);
            vec3 r = room(normalize(vec3(-bent.x, bent.y * 0.6, bent.z) + 0.001));
            col = mix(col, r * 0.9, smoothstep(0.55, 0.98, g) * 0.72);
            col *= 1.0 - 0.45 * smoothstep(0.6, 0.93, g) * (1.0 - smoothstep(0.93, 1.0, g));
          }
          gl_FragColor = vec4(col, 1.0);
        }`,
    })
  );
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}
