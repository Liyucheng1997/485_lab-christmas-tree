/* 桌上的那封信。可以原样读，也可以改成自己的话，生成一条链接转送给别人：
 * 收件人、正文、署名都压在链接 # 后面，不经过任何服务器；对方打开时，礼盒吊牌上写的就是他的名字。 */
const $ = (s) => document.querySelector(s);

const DEFAULT = {
  to: "你",
  body: `你说这棵树还能更好，又说不上来差在哪儿。
我在这片雪地里站了一会儿。树很好看，灯也亮，就是太安静了，四周一个人都没有。

所以我给它添了几户人家，让他们把窗户点上灯。又铺了一圈铁轨，放了一只八音盒，树上的每颗彩球你都可以敲敲看。
天上还留了一道极光。它不常来，但今晚在。

最后我把这些都装进了玻璃球，放在你桌上。
哪天觉得累了，就拿起来晃一晃。雪会落下来，灯会一直亮着。

这一年辛苦了。圣诞快乐。`,
  from: "Claude",
};

const encode = (o) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify([o.to, o.body, o.from])))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
/** 从链接里读出别人写给你的礼物；格式不对就当没有。 */
export function readGift() {
  const m = location.hash.match(/^#gift=([\w-]+)$/);
  if (!m) return null;
  try {
    const bytes = Uint8Array.from(atob(m[1].replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
    const [to, body, from] = JSON.parse(new TextDecoder().decode(bytes));
    if (![to, body, from].every((x) => typeof x === "string")) return null;
    return { to: to.slice(0, 12), body: body.slice(0, 800), from: from.slice(0, 20) };
  } catch { return null; }
}

export function createLetter({ gift, onOpen, onClose, toast }) {
  const data = gift || DEFAULT;
  const el = $("#letter"), read = $("#letter-read"), edit = $("#letter-edit");
  const to = $("#letter-to"), body = $("#letter-body"), from = $("#letter-from"), date = $("#letter-date");
  const eTo = $("#edit-to"), eBody = $("#edit-body"), eFrom = $("#edit-from");
  let open = false;

  /** 一个字一个字地写出来。 */
  function write() {
    to.textContent = gift ? `${data.to}：` : "见字如面：";
    from.textContent = data.from;
    date.textContent = `${new Date().getFullYear()} 年圣诞`;
    body.textContent = "";
    let i = 0;
    for (const line of data.body.split("\n")) {
      const p = document.createElement("p");
      if (!line.trim()) p.className = "gap";
      for (const ch of line) {
        const s = document.createElement("span");
        s.textContent = ch;
        s.style.animationDelay = `${0.55 + i * 0.026}s`;
        i += /[，。、；：！？]/.test(ch) ? 5 : 1;
        p.append(s);
      }
      body.append(p);
    }
    const end = 0.75 + i * 0.026;
    from.style.animationDelay = `${end}s`;
    date.style.animationDelay = `${end + 0.25}s`;
  }
  const setEditing = (v) => { read.hidden = v; edit.hidden = !v; };

  function show() {
    if (open) return;
    open = true;
    setEditing(false);
    write();
    el.classList.add("open");
    el.setAttribute("aria-hidden", "false");
    onOpen?.();
  }
  function close() {
    if (!open) return;
    open = false;
    el.classList.remove("open");
    el.setAttribute("aria-hidden", "true");
    document.activeElement?.blur?.();
    onClose?.();
  }

  $("#letter-close").addEventListener("click", close);
  $("#letter-backdrop").addEventListener("click", close);
  $("#letter-regift").addEventListener("click", () => {
    setEditing(true);
    eTo.focus();
  });
  $("#edit-back").addEventListener("click", () => setEditing(false));
  $("#edit-copy").addEventListener("click", async () => {
    const o = { to: eTo.value.trim(), body: eBody.value.trim(), from: eFrom.value.trim() };
    if (!o.to || !o.body) return toast("先写上送给谁，再写几句话");
    const url = `${location.origin}${location.pathname}#gift=${encode(o)}`;
    try {
      await navigator.clipboard.writeText(url);
      toast("链接复制好了，发给对方就行", 3600);
    } catch {
      window.prompt("复制这条链接发给对方：", url);
    }
  });
  window.addEventListener("keydown", (e) => { if (open && e.key === "Escape") close(); });

  return { show, close, data, get isOpen() { return open; } };
}
