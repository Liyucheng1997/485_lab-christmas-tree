/* 照片查看器：一张放大的拍立得。标题、故事、日期都能直接在上面改；可以前后翻，也可以自动播放（年度回顾）。 */
const $ = (s) => document.querySelector(s);
const SLIDE_SECONDS = 5.5;

export function createViewer({ onMeta, onDelete, onShow, onClose, onEnd }) {
  const el = $("#viewer"), polaroid = $("#polaroid"), img = $("#viewer-img");
  const caption = $("#viewer-caption"), note = $("#viewer-note"), date = $("#viewer-date");
  const indexEl = $("#viewer-index"), playBtn = $("#viewer-play"), delBtn = $("#viewer-delete"), progress = $("#viewer-progress");

  let list = [], index = 0, url = null, isOpen = false, playing = false, timer = 0, swapTimer = 0, delArmed = 0;
  const current = () => list[index];

  function fill(item) {
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(item.rec.blob);
    img.src = url;
    caption.value = item.rec.caption || "";
    note.value = item.rec.note || "";
    date.value = item.rec.date || "";
    indexEl.textContent = `${index + 1} / ${list.length}`;
    disarmDelete();
  }

  function show(i, animate = true) {
    index = (i + list.length) % list.length;
    timer = 0;
    const item = current();
    onShow?.(item);
    clearTimeout(swapTimer);
    if (!animate) return fill(item);
    polaroid.classList.add("swap");
    swapTimer = setTimeout(() => {
      fill(item);
      const done = () => polaroid.classList.remove("swap");
      img.decode ? img.decode().then(done, done) : done();
    }, 210);
  }

  function setPlaying(v) {
    playing = v && list.length > 1;
    timer = 0;
    el.classList.toggle("playing", playing);
    playBtn.classList.toggle("on", playing);
    playBtn.querySelector("span").textContent = playing ? "暂停" : "自动播放";
    playBtn.querySelector("svg").innerHTML = playing ? '<path d="M7 5h4v14H7zM13 5h4v14h-4z"/>' : '<path d="m8 5 11 7-11 7z"/>';
    progress.style.width = "0%";
  }

  function open(item, items, { autoplay = false } = {}) {
    list = items;
    isOpen = true;
    el.classList.add("open");
    el.setAttribute("aria-hidden", "false");
    show(Math.max(0, list.indexOf(item)), false);
    setPlaying(autoplay);
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    setPlaying(false);
    el.classList.remove("open");
    el.setAttribute("aria-hidden", "true");
    document.activeElement?.blur?.();
    onClose?.(current());
  }

  function disarmDelete() {
    clearTimeout(delArmed);
    delArmed = 0;
    delBtn.textContent = "从树上摘下";
  }

  caption.addEventListener("input", () => onMeta(current(), { caption: caption.value.trim() }));
  note.addEventListener("input", () => onMeta(current(), { note: note.value }));
  date.addEventListener("change", () => onMeta(current(), { date: date.value }));
  for (const field of [caption, note, date]) field.addEventListener("focus", () => setPlaying(false));
  caption.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); note.focus(); } });

  $("#viewer-prev").addEventListener("click", () => show(index - 1));
  $("#viewer-next").addEventListener("click", () => show(index + 1));
  $("#viewer-close").addEventListener("click", close);
  $("#viewer-backdrop").addEventListener("click", close);
  playBtn.addEventListener("click", () => setPlaying(!playing));
  delBtn.addEventListener("click", () => {
    if (!delArmed) {
      delBtn.textContent = "再点一次确认";
      delArmed = setTimeout(disarmDelete, 2600);
      return;
    }
    const item = current();
    list.splice(index, 1);
    onDelete(item);
    if (!list.length) return close();
    show(Math.min(index, list.length - 1));
  });

  window.addEventListener("keydown", (e) => {
    if (!isOpen) return;
    const typing = /INPUT|TEXTAREA/.test(document.activeElement?.tagName || "");
    if (e.key === "Escape") { typing ? document.activeElement.blur() : close(); }
    else if (typing) return;
    else if (e.key === "ArrowLeft") show(index - 1);
    else if (e.key === "ArrowRight") show(index + 1);
    else if (e.key === " ") { e.preventDefault(); setPlaying(!playing); }
  });

  function tick(dt) {
    if (!isOpen || !playing) return;
    timer += dt;
    progress.style.width = `${Math.min(100, (timer / SLIDE_SECONDS) * 100)}%`;
    if (timer < SLIDE_SECONDS) return;
    if (index >= list.length - 1) { close(); onEnd?.(); }
    else show(index + 1);
  }

  return { open, close, tick, get isOpen() { return isOpen; } };
}
