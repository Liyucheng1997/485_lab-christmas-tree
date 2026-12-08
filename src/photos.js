import * as THREE from "three";
import { clamp, lerp } from "./util.js";
import { TREE } from "./tree.js";

/* 挂在树上的照片：拍立得样式的卡片，用小木夹和红绳挂着，会随风轻轻晃。
 * 照片存在浏览器本地（IndexedDB），刷新、关掉再开都还在，不会上传到任何地方。 */

const DB_NAME = "christmas-memory-tree", STORE = "photos";
const CARD_W = 0.36, MARGIN = 0.019, STRIP = 0.092, STRING = 0.07, PX = 1700;
const TILT = -0.19; // 卡片下缘略微外翘，像靠在枝叶上
const FONT_HAND = '"KaiTi","STKaiti","Kaiti SC","楷体","Songti SC",serif';

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
const tx = (db, mode, fn) =>
  new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const r = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(r?.result);
    t.onerror = () => reject(t.error);
  });

/** 从 JPEG 的 EXIF 里读拍摄时间；读不到就返回 null（调用方退回到文件修改时间）。 */
async function exifDate(file) {
  try {
    const buf = await file.slice(0, 256 * 1024).arrayBuffer();
    const dv = new DataView(buf);
    if (dv.getUint16(0) !== 0xffd8) return null;
    let o = 2;
    while (o + 4 < dv.byteLength) {
      const marker = dv.getUint16(o), size = dv.getUint16(o + 2);
      if (marker === 0xffe1 && dv.getUint32(o + 4) === 0x45786966) {
        const t0 = o + 10, le = dv.getUint16(t0) === 0x4949;
        const u16 = (p) => dv.getUint16(p, le), u32 = (p) => dv.getUint32(p, le);
        const readIFD = (start, want) => {
          const n = u16(start), out = {};
          for (let i = 0; i < n; i++) {
            const e = start + 2 + i * 12, tag = u16(e);
            if (want.includes(tag)) out[tag] = { count: u32(e + 4), value: u32(e + 8) };
          }
          return out;
        };
        const str = (ent) => {
          let s = "";
          for (let i = 0; i < Math.min(ent.count, 19); i++) s += String.fromCharCode(dv.getUint8(t0 + ent.value + i));
          return s;
        };
        const ifd0 = readIFD(t0 + u32(t0 + 4), [0x8769, 0x0132]);
        let text = null;
        if (ifd0[0x8769]) {
          const ex = readIFD(t0 + ifd0[0x8769].value, [0x9003, 0x9004]);
          const ent = ex[0x9003] || ex[0x9004];
          if (ent) text = str(ent);
        }
        if (!text && ifd0[0x0132]) text = str(ifd0[0x0132]);
        const m = text && text.match(/^(\d{4}):(\d{2}):(\d{2})/);
        return m && +m[1] > 1990 ? `${m[1]}-${m[2]}-${m[3]}` : null;
      }
      if ((marker & 0xff00) !== 0xff00) break;
      o += 2 + size;
    }
  } catch { /* 读不了就算了 */ }
  return null;
}

const isoDate = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

function scaledCanvas(source, maxSide) {
  const k = Math.min(1, maxSide / Math.max(source.width, source.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(source.width * k));
  c.height = Math.max(1, Math.round(source.height * k));
  const g = c.getContext("2d");
  g.imageSmoothingQuality = "high";
  g.drawImage(source, 0, 0, c.width, c.height);
  return c;
}

export async function createPhotos({ stage, tree, onChange = () => {} }) {
  const group = new THREE.Group();
  group.name = "photos";
  const items = [];
  let db = null;
  try { db = await openDB(); } catch (e) { console.warn("本地存储不可用，照片这次不会被保存", e); }
  const save = (rec) => db && tx(db, "readwrite", (s) => s.put(rec)).catch((e) => console.warn(e));

  const paperMat = new THREE.MeshStandardMaterial({ color: 0xf4f0e6, roughness: 0.8 });
  const stringMat = new THREE.MeshStandardMaterial({ color: 0xb3202a, roughness: 0.7 });
  const clipMat = new THREE.MeshStandardMaterial({ color: 0xc79a62, roughness: 0.75 });
  const stringGeo = new THREE.CylinderGeometry(0.0022, 0.0022, STRING + 0.02, 5).translate(0, -STRING / 2, 0);
  const clipGeo = new THREE.BoxGeometry(0.022, 0.056, 0.016);
  const maxAniso = stage.renderer.capabilities.getMaxAnisotropy();

  const Y_MIN = tree.stats.yMin + 0.85, Y_MAX = TREE.H - 0.85;

  function drawCard(item) {
    const { rec, canvas, source } = item;
    const g = canvas.getContext("2d");
    const W = canvas.width, H = canvas.height;
    const paper = g.createLinearGradient(0, 0, W, H);
    paper.addColorStop(0, "#fdfbf5");
    paper.addColorStop(1, "#f3eee2");
    g.fillStyle = paper;
    g.fillRect(0, 0, W, H);

    const mx = MARGIN * PX, pw = W - mx * 2, ph = item.photoH * PX;
    const sa = source.width / source.height, da = pw / ph;
    let sx = 0, sy = 0, sw = source.width, sh = source.height;
    if (sa > da) { sw = sh * da; sx = (source.width - sw) / 2; } else { sh = sw / da; sy = (source.height - sh) * 0.38; }
    g.drawImage(source, sx, sy, sw, sh, mx, mx, pw, ph);
    g.strokeStyle = "rgba(0,0,0,.14)";
    g.lineWidth = 2;
    g.strokeRect(mx + 1, mx + 1, pw - 2, ph - 2);

    const y0 = mx + ph, strip = H - y0;
    const date = (rec.date || "").replaceAll("-", ".");
    g.textAlign = "center";
    g.textBaseline = "middle";
    if (rec.caption) {
      let size = 50;
      do { g.font = `600 ${size}px ${FONT_HAND}`; size -= 2; } while (g.measureText(rec.caption).width > W - 56 && size > 22);
      g.fillStyle = "#2a2826";
      g.fillText(rec.caption, W / 2, y0 + strip * 0.4);
      g.font = `500 24px "Segoe UI","PingFang SC",sans-serif`;
      g.fillStyle = "#8d887d";
      g.fillText(date, W / 2, y0 + strip * 0.79);
    } else {
      g.font = `500 34px "Segoe UI","PingFang SC",sans-serif`;
      g.fillStyle = "#77736a";
      g.fillText(date, W / 2, y0 + strip * 0.52);
    }
    item.texture.needsUpdate = true;
  }

  function build(rec, source) {
    const aspect = clamp(rec.w / rec.h, 0.78, 1.32);
    const photoH = (CARD_W - MARGIN * 2) / aspect;
    const cardH = MARGIN + photoH + STRIP;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(CARD_W * PX);
    canvas.height = Math.round(cardH * PX);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(8, maxAniso);

    // 照片自己带一点微光：关着灯的深夜里也能看清挂了什么
    const front = new THREE.MeshStandardMaterial({ map: texture, emissiveMap: texture, emissive: 0xffffff, emissiveIntensity: 0.2, roughness: 0.62 });
    const card = new THREE.Mesh(new THREE.BoxGeometry(CARD_W, cardH, 0.006), [paperMat, paperMat, paperMat, paperMat, front, paperMat]);
    card.position.y = -(STRING + cardH / 2);
    card.castShadow = true;
    const clip = new THREE.Mesh(clipGeo, clipMat);
    clip.position.y = -STRING - 0.012;
    const pivot = new THREE.Group();
    pivot.rotation.order = "YXZ";
    pivot.add(new THREE.Mesh(stringGeo, stringMat), clip, card);

    const item = { rec, source, canvas, texture, front, card, pivot, cardH, photoH, phase: Math.random() * 6.28, hover: 0, hovering: false, born: -1 };
    card.userData.item = item;
    drawCard(item);
    place(item, rec.y, rec.ang);
    group.add(pivot);
    items.push(item);
    return item;
  }

  /** 卡片挂点的位置：贴着树冠轮廓，按卡片中段的半径来放，免得下半截埋进枝叶里。 */
  function place(item, y, ang) {
    y = clamp(y, Y_MIN, Y_MAX);
    item.rec.y = y;
    item.rec.ang = ang;
    const r = tree.hullRadius(y - STRING - item.cardH * 0.35) + 0.035;
    item.pivot.position.set(Math.sin(ang) * r, y, Math.cos(ang) * r);
    item.pivot.rotation.y = ang;
  }

  const overlaps = (y, ang, h, self) =>
    items.some((o) => {
      if (o === self) return false;
      let da = Math.abs(ang - o.rec.ang) % (Math.PI * 2);
      if (da > Math.PI) da = Math.PI * 2 - da;
      const r = tree.hullRadius(y - 0.2) + 0.05;
      return da * r < CARD_W + 0.03 && Math.abs(y - o.rec.y) < (h + o.cardH) / 2 + 0.06;
    });

  /** 在 (y, ang) 附近找一个不和别的照片重叠的位置。 */
  function findFree(y, ang, h, self) {
    y = clamp(y, Y_MIN, Y_MAX);
    if (!overlaps(y, ang, h, self)) return { y, ang };
    for (let ring = 1; ring < 14; ring++) {
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * Math.PI * 2 + ring;
        const yy = clamp(y + Math.sin(a) * ring * 0.11, Y_MIN, Y_MAX);
        const aa = ang + (Math.cos(a) * ring * 0.11) / Math.max(tree.hullRadius(yy), 0.3);
        if (!overlaps(yy, aa, h, self)) return { y: yy, ang: aa };
      }
    }
    return { y, ang };
  }

  /** 没拖到树上（比如用按钮添加）时：优先挂在朝着镜头的这一面。 */
  function autoSlot(h, n) {
    const cam = stage.camera.position;
    const camAng = Math.atan2(cam.x, cam.z);
    for (let i = 0; i < 240; i++) {
      const j = i + n * 7;
      const f1 = (j * 0.6180339) % 1, f2 = (j * 0.7548777) % 1;
      const y = lerp(Y_MIN + 0.1, Y_MAX - 0.1, f1);
      const spread = i < 60 ? 0.8 : Math.PI;
      const ang = camAng + (f2 - 0.5) * 2 * spread;
      if (!overlaps(y, ang, h)) return { y, ang };
    }
    return { y: lerp(Y_MIN, Y_MAX, Math.random()), ang: Math.random() * 6.28 };
  }

  async function load() {
    if (!db) return;
    const recs = (await tx(db, "readonly", (s) => s.getAll())) || [];
    for (const rec of recs) {
      try {
        const bmp = await createImageBitmap(rec.blob);
        build(rec, scaledCanvas(bmp, 720));
        bmp.close?.();
      } catch (e) { console.warn("有一张照片读不出来，跳过", e); }
    }
    stage.refreshShadow();
    onChange();
  }

  /** files：拖进来或选中的图片；at：落在树上的位置（可为空）。返回 {added, failed}。 */
  async function addFiles(files, at) {
    const added = [];
    let failed = 0, first = true;
    for (const file of files) {
      if (!file.type.startsWith("image/")) { failed++; continue; }
      try {
        const bmp = await createImageBitmap(file);
        const big = scaledCanvas(bmp, 2000);
        bmp.close?.();
        const blob = await new Promise((res) => big.toBlob(res, "image/jpeg", 0.9));
        const rec = {
          id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()),
          blob, w: big.width, h: big.height, caption: "", note: "",
          date: (await exifDate(file)) || isoDate(file.lastModified || Date.now()),
          y: 0, ang: 0, createdAt: Date.now(),
        };
        const aspect = clamp(rec.w / rec.h, 0.78, 1.32);
        const cardH = MARGIN + (CARD_W - MARGIN * 2) / aspect + STRIP;
        let spot;
        if (at && first) spot = findFree(at.y + STRING + cardH / 2, at.ang, cardH);
        else if (at) spot = findFree(at.y + STRING + cardH / 2 + (Math.random() - 0.5) * 0.5, at.ang + (Math.random() - 0.5) * 0.9, cardH);
        else spot = autoSlot(cardH, items.length);
        first = false;
        rec.y = spot.y; rec.ang = spot.ang;
        const item = build(rec, scaledCanvas(big, 720));
        item.born = stage.rig.elapsed;
        item.pivot.scale.setScalar(0.01);
        added.push(item);
        save(rec);
      } catch (e) {
        console.warn("无法读取图片", file.name, e);
        failed++;
      }
    }
    if (added.length) { stage.refreshShadow(); onChange(); }
    return { added, failed };
  }

  const cards = () => items.map((it) => it.card);
  function pick(raycaster) {
    const hit = raycaster.intersectObjects(cards(), false)[0];
    return hit ? hit.object.userData.item : null;
  }

  /** 射线落在树冠的哪儿 → {y, ang}；没碰到树返回 null。 */
  function dropTarget(raycaster) {
    const hit = raycaster.intersectObject(tree.hullMesh, false)[0];
    if (!hit) return null;
    return { y: hit.point.y, ang: Math.atan2(hit.point.x, hit.point.z) };
  }

  function dragTo(item, target) {
    place(item, target.y + STRING + item.cardH / 2, target.ang);
  }
  function commitMove(item) {
    const spot = findFree(item.rec.y, item.rec.ang, item.cardH, item);
    place(item, spot.y, spot.ang);
    item.born = stage.rig.elapsed - 0.25; // 松手后再晃两下
    save(item.rec);
    stage.refreshShadow();
  }

  function updateMeta(item, patch) {
    Object.assign(item.rec, patch);
    drawCard(item);
    clearTimeout(item.saveTimer); // 打字时别每个字都往硬盘写一遍照片
    item.saveTimer = setTimeout(() => save(item.rec), 400);
    onChange();
  }

  function dispose(item) {
    group.remove(item.pivot);
    item.texture.dispose();
    item.front.dispose();
    item.card.geometry.dispose();
  }
  function remove(item) {
    const i = items.indexOf(item);
    if (i < 0) return;
    items.splice(i, 1);
    dispose(item);
    if (db) tx(db, "readwrite", (s) => s.delete(item.rec.id)).catch(() => {});
    stage.refreshShadow();
    onChange();
  }
  function clear() {
    for (const it of items.splice(0)) dispose(it);
    if (db) tx(db, "readwrite", (s) => s.clear()).catch(() => {});
    stage.refreshShadow();
    onChange();
  }

  /** 按日期排好的时间线：年度回顾按这个顺序播。 */
  const sorted = () => [...items].sort((a, b) => (a.rec.date || "").localeCompare(b.rec.date || "") || a.rec.createdAt - b.rec.createdAt);

  const tmp = new THREE.Vector3();
  function viewOf(item) {
    item.pivot.updateMatrixWorld(true);
    const center = item.card.getWorldPosition(new THREE.Vector3());
    const dir = tmp.set(Math.sin(item.rec.ang), 0.16, Math.cos(item.rec.ang)).clone().normalize();
    return { center, dir };
  }

  function setHover(item) {
    for (const it of items) it.hovering = it === item;
  }

  function update(elapsed, dt, wind) {
    const k = 1 - Math.exp(-dt * 10);
    for (const it of items) {
      it.hover += ((it.hovering ? 1 : 0) - it.hover) * k;
      const age = it.born < 0 ? 10 : elapsed - it.born;
      const settle = Math.exp(-age * 2.0) * Math.sin(age * 7.5) * 0.3; // 刚挂上去时荡几下
      const pop = it.born < 0 ? 1 : 1 - Math.exp(-age * 9) * Math.cos(age * 11);
      const amp = 0.018 + wind * 0.1;
      it.pivot.rotation.z = Math.sin(elapsed * 1.25 + it.phase) * amp + Math.sin(elapsed * 0.53 + it.phase * 2.1) * amp * 0.6 + settle;
      it.pivot.rotation.x = TILT + Math.sin(elapsed * 0.9 + it.phase * 1.7) * (0.012 + wind * 0.05) - it.hover * 0.06;
      it.pivot.scale.setScalar(Math.max(0.01, pop) * (1 + it.hover * 0.07));
      it.front.emissiveIntensity = 0.2 + it.hover * 0.22;
    }
  }

  return { group, items, load, addFiles, pick, dropTarget, dragTo, commitMove, updateMeta, remove, clear, sorted, viewOf, setHover, update };
}
