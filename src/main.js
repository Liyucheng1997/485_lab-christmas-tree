import "./glass.css";
import "./style.css";
import * as THREE from "three";
import { createStage } from "./stage.js";
import { buildTree } from "./tree.js";
import { createDecor, PALETTES, MODES } from "./decor.js";
import { createSnow } from "./snow.js";
import { createPhotos } from "./photos.js";
import { createViewer } from "./viewer.js";

const $ = (s) => document.querySelector(s);
const canvas = $("#scene");

// ------------------------------------------------------------------ 设置（记在本地，下次打开还是上次的样子）
const SETTINGS_KEY = "christmas-tree-settings";
const S = Object.assign(
  { lights: false, palette: "warm", mode: "twinkle", brightness: 0.8, snowing: true, sky: 0.82, snow: 0.42, wind: 0.2, fog: 0.22, cover: 0.55, autoRotate: true },
  (() => { try { return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; } catch { return {}; } })()
);
const saveSettings = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(S));
const PRESETS = {
  静夜: { sky: 0.92, snow: 0.16, wind: 0.06, fog: 0.14, cover: 0.45, snowing: true },
  初雪: { sky: 0.66, snow: 0.45, wind: 0.2, fog: 0.26, cover: 0.28, snowing: true },
  暴风雪: { sky: 0.85, snow: 1, wind: 0.85, fog: 0.62, cover: 0.95, snowing: true },
  黄昏: { sky: 0.06, snow: 0.3, wind: 0.14, fog: 0.2, cover: 0.5, snowing: true },
};

// ------------------------------------------------------------------ 场景
const stage = createStage(canvas);
const tree = buildTree();
stage.scene.add(tree.group);
const decor = createDecor(tree, stage);
stage.scene.add(decor.group);
const snow = createSnow(stage);
stage.scene.add(snow.points);

const photos = await createPhotos({ stage, tree, onChange: refreshBrand });
stage.scene.add(photos.group);

// 环境参数的「当前值」缓缓追上设置值：切场景、拖滑块都是渐变的
const cur = { sky: S.sky, snow: S.snowing ? S.snow : 0, wind: S.wind, fog: S.fog, cover: S.cover };
snow.state.shown = cur.snow;

function applyInstant() {
  decor.state.on = S.lights;
  decor.state.mode = S.mode;
  decor.state.brightness = S.brightness;
  if (decor.state.palette !== S.palette) decor.setPalette(S.palette);
  stage.rig.autoRotate = S.autoRotate;
}
applyInstant();

// ------------------------------------------------------------------ 提示条
const toastEl = $("#toast");
let toastTimer = 0;
function toast(text, ms = 2600) {
  toastEl.textContent = text;
  toastEl.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove("on"), ms);
}

function refreshBrand() {
  const n = photos.items.length;
  const years = photos.items.map((it) => +(it.rec.date || "").slice(0, 4)).filter(Boolean);
  // 标题里的年份：照片最多的那一年，没有照片就用今年
  const count = {};
  for (const y of years) count[y] = (count[y] || 0) + 1;
  const best = Object.keys(count).sort((a, b) => count[b] - count[a])[0];
  $("#brand-year").textContent = best || new Date().getFullYear();
  $("#brand-sub").textContent = n ? `树上挂着 ${n} 段回忆 · 点击照片翻看` : "把照片拖到树上，挂起这一年的回忆";
}

// ------------------------------------------------------------------ 查看器 / 年度回顾
const viewer = createViewer({
  onMeta: (item, patch) => photos.updateMeta(item, patch),
  onDelete: (item) => photos.remove(item),
  onShow: (item) => {
    const { center, dir } = photos.viewOf(item);
    stage.flyTo(center, dir, 2.5, 1.5);
  },
  onClose: () => { stage.rig.hold = false; },
  onEnd: () => {
    stage.flyHome(2.4);
    toast(`这就是你的 ${$("#brand-year").textContent}，圣诞快乐`, 4200);
  },
});
function openPhoto(item, autoplay = false) {
  stage.rig.hold = true;
  viewer.open(item, photos.sorted(), { autoplay });
}
function startRecap() {
  const list = photos.sorted();
  if (!list.length) return toast("树上还没有照片，先拖几张上来吧");
  if (!S.lights) setLights(true);
  openPhoto(list[0], true);
}

// ------------------------------------------------------------------ 灯
function setLights(on) {
  S.lights = on;
  decor.state.on = on;
  $("#btn-light").classList.toggle("on", on);
  $("#btn-light span").textContent = on ? "熄灯" : "点灯";
  saveSettings();
}
function setSnowing(on) {
  S.snowing = on;
  $("#btn-snow").classList.toggle("on", on);
  $("#btn-snow span").textContent = on ? "雪停" : "下雪";
  saveSettings();
}

// ------------------------------------------------------------------ 面板
const panel = $("#panel");
function setPanel(open) {
  panel.classList.toggle("open", open);
  panel.setAttribute("aria-hidden", String(!open));
  $("#btn-panel").classList.toggle("on", open);
}
$("#btn-panel").addEventListener("click", () => setPanel(!panel.classList.contains("open")));
$("#panel-close").addEventListener("click", () => setPanel(false));
$("#btn-light").addEventListener("click", () => setLights(!S.lights));
$("#btn-snow").addEventListener("click", () => setSnowing(!S.snowing));
$("#btn-recap").addEventListener("click", startRecap);
$("#btn-add").addEventListener("click", () => $("#file").click());
$("#file").addEventListener("change", async (e) => {
  await hang([...e.target.files], null);
  e.target.value = "";
});
$("#btn-home").addEventListener("click", () => stage.flyHome());

// 配色
const paletteBox = $("#palettes");
for (const [key, p] of Object.entries(PALETTES)) {
  const b = document.createElement("button");
  b.className = "swatch";
  b.dataset.key = key;
  const dots = [...new Set(p.colors)].slice(0, 4).map((c) => `<i style="color:#${c.toString(16).padStart(6, "0")}"></i>`).join("");
  b.innerHTML = `<span class="dots">${dots}</span>${p.name}`;
  b.addEventListener("click", () => { S.palette = key; decor.setPalette(key); syncPanel(); saveSettings(); });
  paletteBox.append(b);
}
// 模式（分段控件，选中块弹簧滑动）
const modeBox = $("#modes"), thumb = modeBox.querySelector(".thumb");
for (const [key, name] of Object.entries(MODES)) {
  const b = document.createElement("button");
  b.dataset.key = key;
  b.textContent = name;
  b.addEventListener("click", () => { S.mode = key; decor.state.mode = key; syncPanel(); saveSettings(); });
  modeBox.append(b);
}
// 场景预设
const presetBox = $("#presets");
for (const name of Object.keys(PRESETS)) {
  const b = document.createElement("button");
  b.className = "lg-pill";
  b.textContent = name;
  b.addEventListener("click", () => {
    Object.assign(S, PRESETS[name]);
    setSnowing(S.snowing);
    syncPanel();
    for (const x of presetBox.children) x.classList.toggle("on", x === b);
    saveSettings();
  });
  presetBox.append(b);
}
// 滑块
const sliders = [...document.querySelectorAll('input[type="range"][data-key]')];
for (const input of sliders) {
  input.addEventListener("input", () => {
    const key = input.dataset.key;
    S[key] = +input.value;
    if (key === "brightness") decor.state.brightness = S.brightness;
    if (key === "snow" && !S.snowing && S.snow > 0) setSnowing(true);
    for (const x of presetBox.children) x.classList.remove("on");
    syncSlider(input);
    saveSettings();
  });
}
function syncSlider(input) {
  const v = S[input.dataset.key];
  input.value = v;
  input.style.setProperty("--p", `${v * 100}%`);
  input.nextElementSibling.textContent = Math.round(v * 100);
}
const rotateSw = $("#sw-rotate");
rotateSw.addEventListener("click", () => { S.autoRotate = !S.autoRotate; stage.rig.autoRotate = S.autoRotate; syncPanel(); saveSettings(); });

let clearArmed = 0;
$("#btn-clear").addEventListener("click", (e) => {
  const btn = e.currentTarget;
  if (!photos.items.length) return toast("树上还没有照片");
  if (!clearArmed) {
    btn.textContent = "再点一次确认";
    clearArmed = setTimeout(() => { clearArmed = 0; btn.textContent = "摘下全部照片"; }, 2600);
    return;
  }
  clearTimeout(clearArmed);
  clearArmed = 0;
  btn.textContent = "摘下全部照片";
  photos.clear();
  toast("照片都摘下来了");
});

function syncPanel() {
  for (const b of paletteBox.children) b.classList.toggle("on", b.dataset.key === S.palette);
  const buttons = [...modeBox.querySelectorAll("button")];
  buttons.forEach((b) => b.classList.toggle("on", b.dataset.key === S.mode));
  const on = buttons.find((b) => b.dataset.key === S.mode);
  if (on) { thumb.style.left = `${on.offsetLeft}px`; thumb.style.width = `${on.offsetWidth}px`; }
  sliders.forEach(syncSlider);
  rotateSw.classList.toggle("on", S.autoRotate);
  rotateSw.setAttribute("aria-checked", String(S.autoRotate));
}
setLights(S.lights);
setSnowing(S.snowing);
syncPanel();
window.addEventListener("resize", syncPanel);

// ------------------------------------------------------------------ 挂照片
async function hang(files, at) {
  const images = files.filter((f) => f.type.startsWith("image/"));
  if (!images.length) return toast("没有找到可以挂上去的图片");
  const { added, failed } = await photos.addFiles(images, at);
  if (added.length) {
    stage.rig.lastInput = stage.rig.elapsed; // 刚挂上去先别转走
    toast(added.length === 1 ? "挂好了，点击照片可以写下这一刻的故事" : `挂上了 ${added.length} 张照片`);
  }
  if (failed) toast(`有 ${failed} 张图片读不出来（比如 HEIC 格式），已跳过`, 3600);
}

const veil = $("#drop-veil");
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
let dragDepth = 0;
window.addEventListener("dragenter", (e) => { if (hasFiles(e)) { dragDepth++; veil.classList.add("on"); } });
window.addEventListener("dragleave", () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) veil.classList.remove("on"); });
window.addEventListener("dragover", (e) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } });
window.addEventListener("drop", (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  veil.classList.remove("on");
  setRay(e);
  hang([...e.dataTransfer.files], photos.dropTarget(ray));
});

// ------------------------------------------------------------------ 指针：点照片查看、拖照片换位置、点星星点灯
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
function setRay(e) {
  ndc.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, stage.camera);
}
let press = null, lastMove = null;
canvas.addEventListener(
  "pointerdown",
  (e) => {
    if (e.button !== 0) return;
    setRay(e);
    const item = photos.pick(ray);
    press = { item, x: e.clientX, y: e.clientY, dragging: false, t: performance.now() };
    if (item) stage.controls.enabled = false; // 按在照片上：这次拖动归照片，不转镜头
  },
  { capture: true }
);
window.addEventListener("pointermove", (e) => {
  lastMove = e;
  if (!press?.item) return;
  if (!press.dragging && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6) {
    press.dragging = true;
    canvas.style.cursor = "grabbing";
  }
  if (press.dragging) {
    setRay(e);
    const target = photos.dropTarget(ray);
    if (target) photos.dragTo(press.item, target);
  }
});
window.addEventListener("pointerup", (e) => {
  if (!press) return;
  const p = press;
  press = null;
  stage.controls.enabled = true;
  canvas.style.cursor = "";
  if (p.item) {
    if (p.dragging) photos.commitMove(p.item);
    else openPhoto(p.item);
    return;
  }
  // 拖动旋转后松手不算点击
  if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 5 || performance.now() - p.t > 500) return;
  setRay(e);
  if (ray.intersectObject(decor.star.userData.pick, false).length) setLights(!S.lights);
});
function updateHover() {
  if (!lastMove || press || viewer.isOpen) return;
  const e = lastMove;
  lastMove = null;
  if (e.target !== canvas) { photos.setHover(null); canvas.style.cursor = ""; return; }
  setRay(e);
  const item = photos.pick(ray);
  photos.setHover(item);
  const onStar = !item && ray.intersectObject(decor.star.userData.pick, false).length > 0;
  canvas.style.cursor = item || onStar ? "pointer" : "";
}

window.addEventListener("keydown", (e) => {
  if (viewer.isOpen || /INPUT|TEXTAREA/.test(document.activeElement?.tagName || "")) return;
  if (e.key === "l" || e.key === "L") setLights(!S.lights);
  if (e.key === "h" || e.key === "H") { document.body.classList.toggle("bare"); setPanel(false); }
});

// ------------------------------------------------------------------ 主循环
const timer = new THREE.Timer();
let elapsed = 0;
function frame(forceDt) {
  timer.update();
  const dt = forceDt ?? Math.min(timer.getDelta(), 0.05);
  elapsed += dt;

  // 环境缓动
  const k = 1 - Math.exp(-dt * 2.6);
  const want = { sky: S.sky, snow: S.snowing ? S.snow : 0, wind: S.wind, fog: S.fog, cover: S.cover };
  for (const key in cur) cur[key] += (want[key] - cur[key]) * k;
  snow.state.amount = cur.snow;
  snow.state.wind = cur.wind;
  stage.setEnvironment({ sky: cur.sky, snow: snow.state.shown, fog: cur.fog });
  tree.uniforms.uTime.value = elapsed;
  tree.uniforms.uSnow.value = cur.cover;
  tree.uniforms.uSway.value = 0.03 + cur.wind * 0.24;
  // 开灯后辉光稍强一点
  stage.bloom.strength = 0.3 + decor.state.level * 0.14;

  // 面板打开时，把树挪到没被挡住的那一半中间
  const narrow = window.innerWidth < 760;
  const pr = panel.getBoundingClientRect();
  const open = panel.classList.contains("open");
  stage.setInsets({
    right: !narrow && open ? Math.max(0, window.innerWidth - pr.left) : 0,
    // 窄屏时面板从底部升起，树就往上让
    bottom: narrow && open ? Math.max(0, window.innerHeight - pr.top) : document.body.classList.contains("bare") ? 0 : 70,
  });

  updateHover();
  decor.update(elapsed, dt);
  snow.update(elapsed, dt);
  photos.update(elapsed, dt, cur.wind);
  viewer.tick(dt);
  stage.update(elapsed, dt);
  stage.render();
}

await photos.load();
refreshBrand();
stage.refreshShadow();
frame(0.016); // 先画一帧（编译着色器、烘阴影），再揭幕
stage.renderer.setAnimationLoop(() => frame());
requestAnimationFrame(() => {
  $("#loading").classList.add("done");
  stage.playIntro();
});

if (import.meta.env.DEV) {
  window.__debug = { stage, tree, decor, snow, photos, viewer, S, frame, hang, setLights, setPanel, THREE };
  console.info("[圣诞树]", tree.stats, decor.stats);
}
