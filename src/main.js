import "./glass.css";
import "./style.css";
import * as THREE from "three";
import { createStage } from "./stage.js";
import { buildTree } from "./tree.js";
import { createDecor, PALETTES, MODES } from "./decor.js";
import { createSnow } from "./snow.js";
import { createPhotos } from "./photos.js";
import { createViewer } from "./viewer.js";
import { createVillage } from "./village.js";
import { createGlobe } from "./globe.js";
import { createFlurry } from "./flurry.js";
import { createRitual, T_LID, T_STAR, T_OUT, T_END } from "./ritual.js";
import { createLetter } from "./letter.js";
import { readGift } from "./gift.js";
import { createAudio } from "./audio.js";
import { W, clamp, lerp } from "./util.js";

const $ = (s) => document.querySelector(s);
const canvas = $("#scene");

// ------------------------------------------------------------------ 设置（记在本地，下次打开还是上次的样子）
const SETTINGS_KEY = "christmas-tree-settings-2", OPENED_KEY = "christmas-gift-opened";
const S = Object.assign(
  { lights: true, palette: "warm", mode: "music", brightness: 0.8, snowing: true, sky: 0.86, snow: 0.3, wind: 0.16, fog: 0.16, cover: 0.6, aurora: 0.72, volume: 0.8, music: true, autoRotate: true },
  (() => { try { return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; } catch { return {}; } })()
);
const saveSettings = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(S));
const PRESETS = {
  静夜: { sky: 0.92, snow: 0.14, wind: 0.06, fog: 0.1, cover: 0.5, aurora: 0.9, snowing: true },
  初雪: { sky: 0.66, snow: 0.45, wind: 0.2, fog: 0.26, cover: 0.28, aurora: 0.35, snowing: true },
  暴风雪: { sky: 0.85, snow: 1, wind: 0.85, fog: 0.62, cover: 0.95, aurora: 0, snowing: true },
  黄昏: { sky: 0.06, snow: 0.3, wind: 0.14, fog: 0.2, cover: 0.5, aurora: 0, snowing: true },
};

// ------------------------------------------------------------------ 场景
const { gift, error: giftError } = await readGift();
const stage = createStage(canvas);
const { world } = stage;
const tree = buildTree();
world.add(tree.group);
const decor = createDecor(tree, stage);
world.add(decor.group);
const snow = createSnow(stage);
world.add(snow.points);
const village = createVillage(stage);
world.add(village.group);
const flurry = createFlurry(stage);
world.add(flurry.group);
const globe = createGlobe(stage, tree);
const ritual = createRitual({ stage, tree, decor, village, flurry, gift });
const audio = createAudio({ volume: S.volume, music: S.music });

const photos = await createPhotos({ stage, tree, onChange: refreshBrand });
world.add(photos.group);

// 环境参数的「当前值」缓缓追上设置值：切场景、拖滑块都是渐变的
const cur = { sky: S.sky, snow: S.snowing ? S.snow : 0, wind: S.wind, fog: S.fog, cover: S.cover, aurora: 0, dim: 1 };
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
    const far = stage.rig.mode === "out";
    stage.setMode("in");
    stage.flyTo(center, dir, 2.5, far ? 3.6 : 1.5);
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
  $("#btn-snow").setAttribute("aria-checked", String(on));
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
    if (key === "volume") audio.setVolume(S.volume);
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
    const item = phase === "free" && inside() ? photos.pick(ray) : null;
    press = { item, x: e.clientX, y: e.clientY, dragging: false, t: performance.now() };
    if (item && phase === "free") stage.controls.enabled = false; // 按在照片上：这次拖动归照片，不转镜头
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
  stage.releaseControls();
  canvas.style.cursor = "";
  if (p.item) {
    if (p.dragging) photos.commitMove(p.item);
    else openPhoto(p.item);
    return;
  }
  // 拖动旋转后松手不算点击
  if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 5 || performance.now() - p.t > 500) return;
  setRay(e);
  click();
});
const inside = () => W.uOut.value < 0.5;
/** 指针底下是什么：决定鼠标样式，也决定点下去会发生什么。 */
function target() {
  if (phase === "box") return { act: unwrap };
  if (phase !== "free" || stage.rig.anim?.lock) return null;
  if (!inside()) {
    if (globe.pickEnvelope(ray)) return { act: () => letter.show(), envelope: true };
    if (globe.pickGlass(ray)) return { act: () => stage.flyHome() };
    return null;
  }
  if (ray.intersectObject(decor.star.userData.pick, false).length) return { act: () => setLights(!S.lights) };
  const b = decor.pickBauble(ray);
  if (b) return { act: () => {
    decor.ring(b);
    decor.pulse(b.pos.y, 1.1);
    flurry.burst(b.pos.x, b.pos.y, b.pos.z, 16, 0.55, 0.8);
    audio.chime(clamp(b.pos.y / 4.4, 0, 1));
  } };
  if (village.pickTrain(ray)) return { act: () => { village.bump(); audio.play("whistle"); } };
  return null;
}
const click = () => target()?.act();
let hoverEnvelope = false;
function updateHover() {
  if (!lastMove || press || viewer.isOpen) return;
  const e = lastMove;
  lastMove = null;
  if (e.target !== canvas) { photos.setHover(null); canvas.style.cursor = ""; return; }
  setRay(e);
  const item = phase === "free" && inside() ? photos.pick(ray) : null;
  photos.setHover(item);
  const at = item ? null : target();
  hoverEnvelope = !!at?.envelope;
  canvas.style.cursor = item || at ? "pointer" : "";
}

window.addEventListener("keydown", (e) => {
  if (viewer.isOpen || letter.isOpen || /INPUT|TEXTAREA/.test(document.activeElement?.tagName || "")) return;
  if (phase === "box") { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); unwrap(); } return; }
  if (phase === "show") { if (e.key === "Escape") endShow(true); return; }
  if (e.key === " ") { e.preventDefault(); document.activeElement?.blur?.(); shake(); }
  if (e.key === "m" || e.key === "M") setMusic(!S.music);
  if (e.key === "v" || e.key === "V") toggleView();
  if (e.key === "s" || e.key === "S") village.launchSleigh();
  if (e.key === "l" || e.key === "L") setLights(!S.lights);
  if (e.key === "h" || e.key === "H") { document.body.classList.toggle("bare"); setPanel(false); }
});

// ------------------------------------------------------------------ 音乐
audio.onSong = (name) => { $("#song").textContent = `正在放：${name}`; };
function setMusic(on) {
  S.music = on;
  audio.unlock().then(() => audio.setMusic(on));
  $("#btn-music").classList.toggle("on", on);
  if (!on) $("#song").textContent = "八音盒停着";
  saveSettings();
}
$("#btn-music").classList.toggle("on", S.music);
$("#btn-music").addEventListener("click", () => setMusic(!S.music));
// 浏览器要等用户碰一下页面才让出声
window.addEventListener("pointerdown", async () => {
  if (phase !== "free" || audio.ready) return;
  if (await audio.unlock()) audio.setMusic(S.music);
});
village.state.onSleigh = (sec) => audio.play("bells", 0.5, sec - 1);
/** 音高 → 树上的高度：低音在树脚，高音在树梢。 */
const noteY = (m) => clamp(lerp(0.7, 4.3, (m - 68) / 24), 0.55, 4.45);

// ------------------------------------------------------------------ 摇一摇
let shakeT = 9, shakeDir = 1;
function shake() {
  if (phase !== "free" || shakeT < 0.5) return;
  shakeT = 0; shakeDir = -shakeDir;
  flurry.shake(inside() ? 0.8 : 1);
  decor.shakeAll();
  audio.play("shake");
}
$("#btn-shake").addEventListener("click", async () => {
  shake();
  // iPhone 要先问一声才给读加速度；给了以后直接晃手机就行
  try { if (typeof DeviceMotionEvent !== "undefined" && DeviceMotionEvent.requestPermission && !motionOn) motionOn = (await DeviceMotionEvent.requestPermission()) === "granted"; } catch { /* 不给就算了 */ }
});
let motionOn = false;
window.addEventListener("devicemotion", (e) => {
  const a = e.acceleration;
  if (a && Math.hypot(a.x || 0, a.y || 0, a.z || 0) > 15 && shakeT > 1) shake();
});
function updateShake(dt) {
  shakeT += dt;
  const A = shakeT < 2.4 ? Math.exp(-shakeT * 2.1) * (inside() ? 0.16 : 1) : 0, t = shakeT * shakeDir;
  world.position.set(Math.sin(t * 18) * 0.6 * A, Math.abs(Math.sin(t * 9)) * 0.75 * A, Math.sin(t * 13) * 0.2 * A);
  world.rotation.set(0, 0, Math.sin(t * 18 + 0.5) * 0.075 * A);
  return A;
}

// ------------------------------------------------------------------ 远近：雪地里 ↔ 书桌前
function toggleView() {
  if (phase !== "free" || stage.rig.anim?.lock) return;
  if (stage.rig.mode === "in") stage.flyOut(); else stage.flyHome();
}
let toldOut = false;
const viewBtn = $("#btn-view");
stage.rig.onMode = (m) => {
  viewBtn.classList.toggle("on", m === "out");
  document.body.classList.toggle("out", m === "out"); // 坐在书桌前时不需要「把照片拖到树上」的标题
  viewBtn.querySelector("span").textContent = m === "out" ? "回雪地" : "退远看";
  if (m === "out" && phase === "free" && !toldOut) { toldOut = true; setTimeout(() => stage.rig.mode === "out" && toast("摇一摇水晶球，或者打开桌上那封信", 4200), 5400); }
};
viewBtn.addEventListener("click", toggleView);

// ------------------------------------------------------------------ 信
const letter = createLetter({
  gift, toast,
  onOpen: () => { stage.rig.hold = true; audio.play("paper"); },
  onClose: () => { stage.rig.hold = false; stage.rig.lastInput = stage.rig.elapsed; },
});

// ------------------------------------------------------------------ 拆礼物
/* box  盒子还没拆
 * show 正在拆，镜头和世界都听时间线的
 * free 拆完了，随便玩 */
let phase = "box", showT = 0, introAt = -1, photosIn = false;
const captionEl = $("#caption"), mouse = { x: 0, y: 0, sx: 0, sy: 0 };
window.addEventListener("pointermove", (e) => { mouse.x = (e.clientX / window.innerWidth) * 2 - 1; mouse.y = (e.clientY / window.innerHeight) * 2 - 1; });
$("#unwrap-to").textContent = gift?.to || "你";
$("#unwrap").addEventListener("click", unwrap);
$("#skip").addEventListener("click", () => endShow(true));
const CAPTIONS = [
  [T_STAR + 0.5, T_STAR + 4.0, "圣诞快乐", true],
  [T_STAR + 5.2, T_STAR + 9.6, "山脚下的灯，一户一户亮了"],
  [T_OUT - 1.6, T_OUT + 2.6, "再往后退一点"],
  [T_OUT + 4.2, T_END - 0.4, "整个世界，都在你手心里"],
];
function updateCaption(t) {
  const c = CAPTIONS.find(([a, b]) => t >= a && t < b);
  captionEl.classList.toggle("on", !!c);
  if (c && captionEl.textContent !== c[2]) { captionEl.textContent = c[2]; captionEl.classList.toggle("big", !!c[3]); }
}

function seal() {
  phase = "box";
  audio.stopMusic();
  ritual.reset();
  setPanel(false);
  Object.assign(cur, { aurora: 0, dim: 1 });
  village.state.lit = 0;
  decor.state.on = false; decor.state.level = 0;
  photos.group.visible = false; photosIn = false;
  stage.setMode("in");
  stage.rig.anim = null; stage.rig.hold = false;
  document.body.classList.remove("bare", "show", "boot", "out");
  document.body.classList.add("sealed");
  stage.rig.script = () => ritual.camera(-1, mouse.sx, mouse.sy);
}
async function unwrap() {
  if (phase !== "box") return;
  phase = "show";
  document.body.classList.replace("sealed", "show");
  const heard = await audio.unlock();
  introAt = heard && S.music ? audio.playIntro() : -1;
  audio.play("ribbon", 0.2); audio.play("ribbon", 0.9);
  audio.play("open", T_LID); audio.play("star", T_STAR);
  showT = 0;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) endShow(true);
}
/** 收场。jump：没看完就跳过，直接站到树前。 */
function endShow(jump) {
  if (phase !== "show") return;
  phase = "free";
  localStorage.setItem(OPENED_KEY, "1");
  ritual.finish();
  tree.uniforms.uGrow.value = 1;
  Object.assign(decor.state, { dress: 1, starK: 1 });
  stage.rig.script = null;
  photos.group.visible = true;
  document.body.classList.remove("show");
  stage.releaseControls();
  if (jump) { stage.setMode("in"); stage.flyHome(2.2); captionEl.classList.remove("on"); }
  stage.rig.lastInput = stage.rig.elapsed;
  setLights(true);
  stage.refreshShadow();
}
$("#btn-again").addEventListener("click", () => seal());
// 星星落定以后，用户自己动了镜头就把控制权还给他
const grab = () => { if (phase === "show" && showT > T_STAR + 1.5 && showT < T_OUT) { endShow(false); captionEl.classList.remove("on"); } };
canvas.addEventListener("pointerdown", grab, { capture: true });
canvas.addEventListener("wheel", grab, { capture: true, passive: true });

function updateShow(dt) {
  const R = ritual.out;
  mouse.sx += (mouse.x - mouse.sx) * (1 - Math.exp(-dt * 3));
  mouse.sy += (mouse.y - mouse.sy) * (1 - Math.exp(-dt * 3));
  if (phase === "show") {
    // 有音乐就看音频时钟，画面永远踩在拍子上；没有就自己数
    showT = introAt > 0 && audio.ready ? Math.max(0, audio.now - introAt) : showT + dt;
    updateCaption(showT);
    if (showT >= T_OUT) stage.setMode("out");
    stage.rig.script = () => ritual.camera(showT, mouse.sx * Math.max(0, 1 - showT / 3), mouse.sy * Math.max(0, 1 - showT / 3));
    if (!photosIn && showT > T_STAR - 1.2) { photosIn = true; photos.group.visible = true; photos.items.forEach((it) => { it.born = elapsed; }); }
  }
  ritual.apply(phase === "box" ? -1 : showT, elapsed);
  ritual.events(phase === "box" ? -1 : showT);
  tree.uniforms.uGrow.value = R.grow;
  Object.assign(decor.state, { dress: R.dress, starK: R.starK, on: R.lights });
  village.state.lit = R.lit;
  cur.aurora = R.aurora * S.aurora;
  cur.dim = R.dim;
  if (phase === "show" && showT >= T_END) {
    endShow(false);
    captionEl.classList.remove("on");
    setTimeout(() => { if (stage.rig.mode === "out" && !letter.isOpen) { toldOut = true; toast("摇一摇水晶球，或者打开桌上那封信", 5200); } }, 2200);
  }
}

// ------------------------------------------------------------------ 主循环
const timer = new THREE.Timer();
let elapsed = 0;
function frame(forceDt) {
  timer.update();
  const dt = forceDt ?? Math.min(timer.getDelta(), 0.05);
  elapsed += dt;

  // 环境缓动
  const k = 1 - Math.exp(-dt * 2.6);
  const want = { sky: S.sky, snow: S.snowing ? S.snow : 0, wind: S.wind, fog: S.fog, cover: S.cover, aurora: S.aurora, dim: 0 };
  for (const key in want) cur[key] += (want[key] - cur[key]) * k;
  if (phase === "free") village.state.lit += (1 - village.state.lit) * (1 - Math.exp(-dt * 1.2));
  else updateShow(dt);
  const jolt = updateShake(dt);
  audio.poll((e) => {
    if (e.k === "mel") decor.pulse(noteY(e.midi), 0.55 + e.vel * 0.75);
    else decor.pulse(clamp(lerp(0.5, 2.6, (e.midi - 44) / 36), 0.5, 3), e.vel * 0.9);
  });
  audio.setSpace(W.uG.value, cur.wind);
  decor.state.music = audio.playing && audio.ready;
  snow.state.amount = cur.snow;
  snow.state.wind = cur.wind;
  stage.setEnvironment({ sky: cur.sky, snow: snow.state.shown, fog: cur.fog, aurora: cur.aurora, dim: cur.dim });
  tree.uniforms.uTime.value = elapsed;
  tree.uniforms.uSnow.value = cur.cover;
  tree.uniforms.uSway.value = 0.03 + cur.wind * 0.24 + flurry.energy * 0.35 + jolt * 0.4;
  // 开灯后辉光稍强一点
  stage.bloom.strength = 0.3 + decor.state.level * 0.14;

  // 面板打开时，把树挪到没被挡住的那一半中间
  const narrow = window.innerWidth < 760;
  const pr = panel.getBoundingClientRect();
  const open = panel.classList.contains("open");
  stage.setInsets({
    right: !narrow && open ? Math.max(0, window.innerWidth - pr.left) : 0,
    // 窄屏时面板从底部升起，树就往上让
    bottom: narrow && open ? Math.max(0, window.innerHeight - pr.top) : phase !== "free" || document.body.classList.contains("bare") ? 0 : 70,
  });

  updateHover();
  const hv = globe.envelope.userData;
  hv.hover += ((hoverEnvelope ? 1 : 0) - hv.hover) * (1 - Math.exp(-dt * 9));
  decor.update(elapsed, dt);
  village.update(elapsed, dt, { calm: phase !== "free" || viewer.isOpen || letter.isOpen });
  flurry.update(elapsed, dt);
  snow.update(elapsed, dt);
  photos.update(elapsed, dt, cur.wind + flurry.energy * 0.6);
  viewer.tick(dt);
  stage.update(elapsed, dt);
  globe.update(elapsed, dt, { treeLight: decor.state.level });
  ritual.beforeRender();
  stage.render();
}

await photos.load();
refreshBrand();
// 收到别人转送的礼物，或者第一次来：从礼盒开始。拆过了就直接到树前
if (gift || !localStorage.getItem(OPENED_KEY)) seal();
else {
  phase = "free";
  ritual.finish();
  document.body.classList.remove("boot");
  // 从高处远处缓缓推近
  stage.setPose(stage.HOME_TARGET, new THREE.Vector3().setFromSphericalCoords(1, 1.25, -0.2), stage.homeDistance() * 1.3);
}
stage.refreshShadow();
const t1 = performance.now();
frame(0.016); // 先画一帧（编译着色器、烘阴影），再揭幕
if (import.meta.env.DEV) console.info("[圣诞树] 搭好世界", Math.round(t1), "ms，首帧", Math.round(performance.now() - t1), "ms");
stage.renderer.setAnimationLoop(() => frame());
requestAnimationFrame(() => {
  $("#loading").classList.add("done");
  if (phase === "free") stage.flyHome(3.2);
  if (giftError) toast(giftError, 6000);
});

if (import.meta.env.DEV) {
  window.__debug = {
    stage, tree, decor, snow, photos, viewer, village, globe, flurry, ritual, letter, audio, S, W, frame, hang, setLights, setPanel, seal, unwrap, endShow, shake, THREE,
    /** 把开场定格在第 t 秒，截图检查用。 */
    play() { stage.renderer.setAnimationLoop(() => frame()); },
    seek(t) { stage.renderer.setAnimationLoop(null); if (phase !== "show") { seal(); phase = "show"; document.body.classList.replace("sealed", "show"); } introAt = -1; showT = t - 0.016; if (t > T_STAR + 2) decor.state.level = 1; for (let i = 0; i < 3; i++) { frame(0.016); showT = t - 0.016; } },
    /** 把几个时刻拼成一张分镜。 */
    sheet(times, cols = 2) {
      document.querySelector("#dbg-sheet")?.remove();
      const c = document.createElement("canvas"), w = canvas.width, h = canvas.height, rows = Math.ceil(times.length / cols);
      c.id = "dbg-sheet"; c.width = w; c.height = (h * rows) / cols;
      Object.assign(c.style, { position: "fixed", inset: 0, width: "100%", height: "100%", zIndex: 99, objectFit: "contain", background: "#000" });
      const g = c.getContext("2d");
      times.forEach((t, i) => { this.seek(t); g.drawImage(canvas, ((i % cols) * w) / cols, (Math.floor(i / cols) * h) / cols, w / cols, h / cols); });
      document.body.append(c);
    },
    get phase() { return phase; }, get showT() { return showT; },
  };
  console.info("[圣诞树]", tree.stats, decor.stats);
}
