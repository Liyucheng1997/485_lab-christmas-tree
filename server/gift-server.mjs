/* 存信的小服务：只收发密文。钥匙在链接的 # 后面，浏览器不会把它发过来，所以这里看不懂任何一封信。
 *   POST /api/gift      { id, data }  存一封（id 已存在则拒绝，不能覆盖别人的）
 *   GET  /api/gift/:id  取一封
 * 零依赖：node server/gift-server.mjs */
import http from "node:http";
import { mkdirSync, readdirSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const PORT = Number(process.env.PORT) || 4485;
const DIR = process.env.DATA_DIR || "./data";
const MAX_BODY = 8 * 1024, MAX_GIFTS = 50_000;
const ORIGINS = new Set(["https://gift.liyucheng.me", "https://liyucheng1997.github.io", "http://localhost:4825"]);
const ID = /^[\w-]{12}$/, DATA = /^[\w-]{40,8000}$/;

mkdirSync(DIR, { recursive: true });
let count = readdirSync(DIR).length;

/** 每个 IP 在一段时间里最多几次。 */
function limiter(max, ms) {
  const hits = new Map();
  setInterval(() => hits.clear(), ms).unref();
  return (ip) => { const n = (hits.get(ip) || 0) + 1; hits.set(ip, n); return n <= max; };
}
const canWrite = limiter(20, 10 * 60_000), canRead = limiter(120, 60_000);

function body(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => { size += c.length; if (size > MAX_BODY) { reject(Object.assign(new Error("too large"), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

http.createServer(async (req, res) => {
  const origin = req.headers.origin;
  const head = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", Vary: "Origin" };
  if (ORIGINS.has(origin)) Object.assign(head, { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Methods": "GET, POST" });
  const send = (status, obj) => { if (!res.headersSent) res.writeHead(status, head); res.end(obj ? JSON.stringify(obj) : undefined); };
  try {
    const ip = req.headers["x-real-ip"] || req.socket.remoteAddress, url = new URL(req.url, "http://x");
    if (req.method === "OPTIONS") return send(204);
    if (req.method === "GET" && url.pathname === "/api/health") return send(200, { ok: true });
    if (req.method === "GET" && url.pathname.startsWith("/api/gift/")) {
      if (!canRead(ip)) return send(429, { error: "太频繁了" });
      const id = url.pathname.slice("/api/gift/".length);
      if (!ID.test(id)) return send(404, { error: "没有这份礼物" });
      return send(200, { data: await readFile(path.join(DIR, id), "utf8") });
    }
    if (req.method === "POST" && url.pathname === "/api/gift") {
      if (!canWrite(ip)) return send(429, { error: "太频繁了，过几分钟再试" });
      if (count >= MAX_GIFTS) return send(507, { error: "存满了" });
      const { id, data } = JSON.parse(await body(req));
      if (!ID.test(id) || !DATA.test(data)) return send(400, { error: "格式不对" });
      await writeFile(path.join(DIR, id), data, { flag: "wx" });
      count++;
      return send(201, { ok: true });
    }
    send(404, { error: "没有这个地址" });
  } catch (e) {
    if (e.code === "ENOENT") return send(404, { error: "没有这份礼物" });
    if (e.code === "EEXIST") return send(409, { error: "已经有了" });
    if (e instanceof SyntaxError || e instanceof TypeError) return send(400, { error: "格式不对" });
    if (e.status) return send(e.status, { error: "太长了" });
    console.error(e);
    send(500, { error: "服务器出错" });
  }
}).listen(PORT, "127.0.0.1", () => console.log(`gift server on ${PORT}, ${count} gifts in ${DIR}`));
