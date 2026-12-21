/* 转送链接：https://gift.liyucheng.me/#口令
 * 信在浏览器里用口令加密后才存到服务器；口令只在 # 后面，浏览器不会把它发给任何服务器。
 * 所以链接很短，服务器上又只有密文。以前那种把整封信写在链接里的长链接（#gift=…）照样能打开。 */
const HOME = "https://gift.liyucheng.me";
const API = `${location.origin === HOME ? "" : HOME}/api/gift`;
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789"; // 去掉了容易看混的 0O1Il
const LEN = 12;

const utf8 = (s) => new TextEncoder().encode(s);
const toB64 = (u8) => btoa(String.fromCharCode(...u8)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const fromB64 = (s) => Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
const sha = async (s) => new Uint8Array(await crypto.subtle.digest("SHA-256", utf8(s)));

const pack = (o) => JSON.stringify([o.to, o.body, o.from]);
function unpack(text) {
  const [to, body, from] = JSON.parse(text);
  if (![to, body, from].every((x) => typeof x === "string")) throw new Error("格式不对");
  return { to: to.slice(0, 12), body: body.slice(0, 800), from: from.slice(0, 20) };
}

function newSecret() {
  let s = "";
  while (s.length < LEN) for (const b of crypto.getRandomValues(new Uint8Array(LEN))) if (b < 224 && s.length < LEN) s += LETTERS[b % 56];
  return s;
}
/** 口令分出两样东西：存放的位置，和解密的钥匙。知道位置推不出钥匙。 */
async function derive(secret) {
  const [id, key] = await Promise.all([sha(`gift-id:${secret}`), sha(`gift-key:${secret}`)]);
  return { id: toB64(id.slice(0, 9)), key: await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["encrypt", "decrypt"]) };
}

let last = null; // 内容没改就不重复存
export async function createLink(o) {
  const text = pack(o);
  if (last?.text === text) return last.url;
  const secret = newSecret(), { id, key } = await derive(secret), iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, utf8(text)));
  const data = toB64(new Uint8Array([...iv, ...sealed]));
  const res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, data }), signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`存不进去：${res.status}`);
  last = { text, url: `${HOME}/#${secret}` };
  return last.url;
}
/** 存信的服务连不上时的退路：老办法，整封信写进链接。 */
export const createLongLink = (o) => `${location.origin}${location.pathname}#gift=${toB64(utf8(pack(o)))}`;

/** 看看这次打开的是不是别人送的礼物。返回 { gift, error }。 */
export async function readGift() {
  const long = location.hash.match(/^#gift=([\w-]+)$/), short = location.hash.match(/^#([A-Za-z0-9]{12})$/);
  try {
    if (long) return { gift: unpack(new TextDecoder().decode(fromB64(long[1]))) };
    if (!short) return {};
    const { id, key } = await derive(short[1]);
    const res = await fetch(`${API}/${id}`, { signal: AbortSignal.timeout(8000) });
    if (res.status === 404) return { error: "没找到这份礼物，看看链接是不是少了几个字" };
    if (!res.ok) throw new Error(String(res.status));
    const all = fromB64((await res.json()).data);
    return { gift: unpack(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: all.slice(0, 12) }, key, all.slice(12)))) };
  } catch (e) {
    console.warn(e);
    return { error: "这份礼物暂时取不出来，刷新一下再试试" };
  }
}
