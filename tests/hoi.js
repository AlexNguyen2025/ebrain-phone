// Mo app that trong trinh duyet, go cau hoi doi thuong, xem man hinh hien gi. May chu va ghi chu deu bia.
// Chay: node tests/hoi.js   (can playwright)
"use strict";
const { chromium } = require("playwright"), http = require("http"), fs = require("fs"), path = require("path"), crypto = require("crypto");
const ROOT = path.join(__dirname, ".."), KEY = crypto.randomBytes(32);
function lock(o) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", KEY, iv);
  return Buffer.concat([iv, c.update(JSON.stringify(o), "utf8"), c.final(), c.getAuthTag()]).toString("base64");
}
const DIARY = "Tối nay các bé học xong rồi đi ngủ. Mình ngồi một mình, buồn chuyện cơ quan, không kể với ai. " + "Ngày dài quá, học cách im lặng. ".repeat(12);
const DOCS = [
  { id: "L1", title: "Tối nay các bé học xong rồi đi ngủ", text: DIARY, date: "2026-12-20" },
  { id: "L2", title: "Nhật ký", text: "Bé Na học đàn về khóc, tối mình ngồi dỗ mãi. Bí mật nhỏ của hai bố con.", date: "2026-12-21" },
  { id: "L3", title: "Mật khẩu wifi nhà", text: "Mật khẩu wifi nhà: Hoa-Cuc-88", date: "2026-12-01" },
  { id: "L4", title: "Căn cước của Na", text: "Căn cước của Na: 001999000111", date: "2026-12-02" },
  { id: "L5", title: "Nhật ký tháng 11", text: "Đổi mật khẩu wifi nhà: Cu-Ky-77 rồi ngồi khóc. " + "Chuyện riêng dài lắm. ".repeat(40), date: "2026-11-02" },
  { id: "L6", title: "Wifi quán bà Tám: camon-2", text: "Wifi quán bà Tám: camon-2", date: "2026-12-03" }];
const ITEMS = [
  { id: "K1", title: "Lịch học của Na", statement: "Na học tiếng Anh 19h tối thứ 3 và thứ 5.", date: "2026-12-10", label: "known", own: true, topics: [], cats: ["Gia đình"] },
  { id: "K2", title: "Giá thép tháng 12", statement: "Thép cuộn 14.200 đ/kg.", date: "2026-12-11", label: "known", topics: [], cats: ["Công việc"] },
  { id: "K3", title: "Tâm sự buổi tối", statement: "Tối các bé đi học về, mình thấy cô đơn ghê gớm.", date: "2026-12-12", label: "known", own: true, private: true, topics: [], cats: ["Gia đình"] }];
let answer = null, asked = [];
const srv = http.createServer((q, r) => {
  if (q.method === "POST") {
    let b = ""; q.on("data", (c) => b += c); q.on("end", () => {
      const m = JSON.parse(b); let o = { ok: true };
      if (m.action === "phone_pending") o = { ok: true, pending: 0, version: 16 };
      if (m.action === "phone_index") o = { ok: true, updated: "2026-12-29T01:00:00Z", data: JSON.stringify({ items: ITEMS, ket: lock({ n: {}, docs: DOCS }) }), pend: { names: [], items: [], left: 0, remind: 1 } };
      if (m.action === "phone_reminds") o = { ok: true, items: [], open: [] };
      if (m.action === "phone_ask") { asked.push(m.q); o = { ok: true, answer: JSON.stringify(answer) }; }
      r.setHeader("content-type", "application/json"); r.end(JSON.stringify(o));
    });
    return;
  }
  const f = path.join(ROOT, q.url.split(/[?#]/)[0] === "/" ? "index.html" : q.url.split(/[?#]/)[0]);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.statusCode = 404; return r.end(); }
  r.setHeader("content-type", { ".html": "text/html", ".js": "text/javascript", ".png": "image/png" }[path.extname(f)] || "application/json"); r.end(fs.readFileSync(f));
});
const NO = { ok: true, points: [], unknowns: ["Kho chưa có thông tin về việc bé nào học tối nay."] };
const YES = { ok: true, points: [{ text: "Na học tiếng Anh lúc 19h tối thứ 3.", label: "known", sources: [{ title: "Lịch học của Na" }] }], unknowns: [] };
let bad = 0;
function check(name, ok, extra) { if (!ok) bad++; console.log((ok ? "  đạt  " : "  HỎNG ") + name + (ok || !extra ? "" : "\n         " + extra)); }
(async () => {
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  const url = "http://127.0.0.1:" + srv.address().port + "/", br = await chromium.launch();
  const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block", timezoneId: "Asia/Ho_Chi_Minh", locale: "vi-VN" }), p = await ctx.newPage(), errs = [];
  p.on("pageerror", (e) => errs.push(e.message));
  await p.clock.install({ time: new Date("2026-12-29T18:30:00+07:00") });
  await p.addInitScript((c) => localStorage.setItem("ebrain-cfg", JSON.stringify(c)), { u: url + "api", d: "may-thu", v: KEY.toString("base64") });
  await p.goto(url);
  await p.waitForFunction(() => /^9$/.test(document.querySelector("#s-kn").textContent));
  await p.click('nav.bottom [data-v="hoi"]');
  async function ask(q, a) {
    answer = a; asked = [];
    await p.fill("#q", q); await p.press("#q", "Enter"); await p.waitForTimeout(350);
    if (process.env.SHOT) await p.screenshot({ path: path.join(process.env.SHOT, q.replace(/[^\p{L}\p{N}]+/gu, "-") + ".png") });
    return p.evaluate(() => { const b = document.querySelector("#hoi-body"); return { see: b.innerText, all: b.textContent }; });
  }
  const SECRET = /buồn chuyện cơ quan|Bí mật nhỏ|Chuyện riêng|ngồi khóc|về khóc|các bé học xong/;
  let s;
  for (const q of ["tối nay có bé nào học ko", "toi nay co be nao hoc ko", "Tối nay bé nào học?"]) {
    console.log(q);
    s = await ask(q, NO);
    check("không lộ chữ trong nhật ký", !SECRET.test(s.all), (SECRET.exec(s.all) || [])[0]);
    check("không tự bung ghi chú Riêng tư", !/cô đơn/.test(s.see));
    check("nói rõ là chưa có thông tin", /Kho chưa có thông tin về việc bé nào học/.test(s.see));
    check("AI biết hôm nay là ngày nào", /T3 29\/12\/2026/.test((asked[0] || "").normalize("NFKC")), asked[0]);
    s = await ask(q, YES);
    check("có câu trả lời thì hiện câu trả lời", /19h tối thứ 3/.test(s.see) && !SECRET.test(s.all));
  }
  console.log("mai bé nào học?");
  await ask("mai bé nào học?", NO);
  check("AI biết mai là ngày nào", /T4 30\/12\/2026/.test((asked[0] || "").normalize("NFKC")), asked[0]);
  console.log("bấm vào ghi chú kín");
  s = await ask("tối nay có bé nào học ko", NO);
  await p.click("#hoi-body summary");
  if (process.env.SHOT) await p.screenshot({ path: path.join(process.env.SHOT, "mo-danh-sach.png") });
  await p.click("#hoi-body .hit:has(.priv)"); await p.waitForTimeout(150);
  check("vẫn mở đọc được", /buồn chuyện cơ quan|Bí mật nhỏ/.test(await p.innerText("#sheet-panel")));
  await p.click("#sheet-close");
  for (const [q, want] of [["mật khẩu wifi nhà là gì?", /Hoa-Cuc-88/], ["mật khẩu wifi", /Hoa-Cuc-88/], ["số căn cước của Na là bao nhiêu", /001999000111/], ["mat khau wifi nha", /Hoa-Cuc-88/], ["wifi quán bà Tám là gì", /camon-2/]]) {
    console.log(q);
    s = await ask(q, NO);
    check("hiện thẳng số cần tìm, không phải bấm", want.test(s.see), s.see.slice(0, 200));
    check("không lộ nhật ký có nhắc mật khẩu", !SECRET.test(s.all), (SECRET.exec(s.all) || [])[0]);
  }
  for (const q of ["Na", "bé Na", "Na?"]) {
    console.log(q);
    s = await ask(q, YES);
    check("không lộ nhật ký", !SECRET.test(s.all), (SECRET.exec(s.all) || [])[0]);
    check("vẫn hỏi đúng tên, không kèm ngày", asked.every((x) => x === q), asked[0]);
  }
  console.log("giá thép là bao nhiêu");
  s = await ask("giá thép là bao nhiêu", YES);
  check("câu không liên quan ngày thì gửi nguyên văn", asked[0] === "giá thép là bao nhiêu", asked[0]);
  check("không có lỗi JavaScript", !errs.length, errs.join("; "));
  await br.close(); srv.close();
  console.log(bad ? "\nHỎNG " + bad + " chỗ" : "\nĐạt hết"); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
