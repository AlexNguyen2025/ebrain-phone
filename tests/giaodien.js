// Giao dien dien thoai: nut hay bam phai nam trong tam ngon cai, khong de len nhau, khong bi ban phim che, nut Quay lai khong thoat app.
// Chay: node tests/giaodien.js   (can playwright; may chu va ghi chu deu bia)
"use strict";
const { chromium } = require("playwright"), http = require("http"), fs = require("fs"), path = require("path"), ROOT = path.join(__dirname, "..");
const ITEMS = ["Họp giao ban kho thứ Hai", "Giá thép cuộn tháng 12", "Lịch bảo dưỡng xe nâng", "Quy trình nhập hàng mới"].map((t, i) => ({ id: "K" + i, title: t, statement: (t + ": nội dung ghi lại để hỏi lại cho nhanh. ").repeat(i ? 2 : 40), date: "2026-12-2" + i, label: "known", own: true, topics: [], cats: [["Kho vận", "Công việc"][i % 2]] }));
const YES = { ok: true, points: [{ text: "Thép cuộn 14.200 đ/kg.", label: "known", sources: [{ title: ITEMS[1].title }] }], unknowns: [] };
const srv = http.createServer((q, r) => {
  if (q.method === "POST") { let b = ""; q.on("data", (c) => b += c); q.on("end", () => { const a = JSON.parse(b).action; r.end(JSON.stringify(
    a === "phone_pending" ? { ok: true, pending: 1, version: 16 } : a === "phone_index" ? { ok: true, updated: "2026-12-29T01:00:00Z", data: JSON.stringify({ items: ITEMS, ket: "" }), pend: { names: [], items: [], left: 0, remind: 1 } }
      : a === "phone_reminds" ? { ok: true, items: [{ t: "Xuất hóa đơn", w: "15:00 thứ Hai", i: "a" }], open: [{ t: "Gọi thợ", w: "hôm qua", i: "b" }] } : a === "phone_ask" ? { ok: true, answer: JSON.stringify(YES) } : { ok: true })); }); return; }
  const f = path.join(ROOT, q.url.split(/[?#]/)[0] === "/" ? "index.html" : q.url.split(/[?#]/)[0]);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.statusCode = 404; return r.end(); }
  r.setHeader("content-type", { ".html": "text/html", ".js": "text/javascript", ".png": "image/png" }[path.extname(f)] || "application/json"); r.end(fs.readFileSync(f));
});
let bad = 0;
function check(name, ok, extra) { if (!ok) bad++; console.log((ok ? "  đạt  " : "  HỎNG ") + name + (ok || extra === undefined ? "" : "  [" + JSON.stringify(extra) + "]")); }
// moi nut dang thay: (1) bam dung giua no co trung no khong, (2) chu co bi cat khong, (3) co du to khong
const LOOK = () => [...document.querySelectorAll("button, .askbox input, .tap")].map((b) => {
  const r = b.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
  if (!r.width || y < 50 || y > innerHeight || getComputedStyle(b).visibility === "hidden") return null;
  const dock = [...document.querySelectorAll(".dock, nav.bottom")].some((d) => { const k = d.getBoundingClientRect(); return k.height && !d.contains(b) && y >= k.top && y <= k.bottom; });
  const fixed = b.closest(".dock, nav.bottom, #sheet"), at = document.elementFromPoint(x, y), sheet = document.querySelector("#sheet.on");
  if ((dock && !fixed) || (sheet && !sheet.contains(b))) return null;       // dang cuon duoi khay: binh thuong
  return { n: (b.id || b.className || "") + ":" + (b.innerText || "").slice(0, 18).trim(), hit: !!at && (b === at || b.contains(at)), cut: b.tagName !== "INPUT" && (b.scrollHeight > b.clientHeight + 2 || b.scrollWidth > b.clientWidth + 2), w: r.width, h: r.height };
}).filter(Boolean);
(async () => {
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  const url = "http://127.0.0.1:" + srv.address().port + "/", br = await chromium.launch(), errs = [];
  async function phone(w, h, ios) {
    const ctx = await br.newContext({ viewport: { width: w, height: h }, isMobile: w < 800, hasTouch: w < 800, serviceWorkers: "block", timezoneId: "Asia/Ho_Chi_Minh", locale: "vi-VN" }), p = await ctx.newPage();
    p.on("pageerror", (e) => errs.push(e.message)); await p.route(/fonts\.g/, (r) => r.abort());
    await p.addInitScript(([c, ios]) => {
      localStorage.setItem("ebrain-cfg", JSON.stringify(c)); window.webkitSpeechRecognition = function () { this.start = function () {}; this.stop = function () { if (this.onend) this.onend(); }; };
      if (ios) { const v = new EventTarget(); v.height = innerHeight; v.offsetTop = 0; v.scale = 1; Object.defineProperty(window, "visualViewport", { value: v }); }      // iPhone: ban phim de len trang, chi visualViewport nho lai
    }, [{ u: url + "api", d: "may-thu" }, ios]);
    await p.goto(url); await p.waitForFunction(() => document.body.innerText.includes("Gọi thợ")); return p;
  }
  const box = (p, s) => p.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { top: r.top, bottom: r.bottom, h: r.height }; }, s);
  async function clean(p, where) {
    const all = await p.evaluate(LOOK), over = all.filter((b) => !b.hit), cut = all.filter((b) => b.cut), small = all.filter((b) => b.w < 40 || b.h < 40);
    check(where + ": không nút nào bị che", !over.length, over); check(where + ": không chữ nào bị cắt", !cut.length, cut); check(where + ": nút đủ to để bấm", !small.length, small);
    check(where + ": không tràn ngang", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  async function walk(w, h) {
    console.log("máy " + w + "×" + h);
    const p = await phone(w, h), tab = (v) => p.click('nav.bottom [data-v="' + v + '"]');
    for (const s of ["#h-mic", "#h-cam", "#h-type", "#h-paste", "#h-file", "#q", '#askform [type="submit"]']) { const b = await box(p, s); check("Trang chủ: " + s + " trong tầm ngón cái", b.top > h / 2 && b.bottom < h, b); }
    await clean(p, "Trang chủ");
    await tab("hoi"); check("Hỏi: ô hỏi ngay trên thanh dưới", (await box(p, "#q")).top > h * 0.7, await box(p, "#q"));
    if (w < 800) check("Hỏi: không tự bật bàn phím", await p.evaluate(() => document.activeElement.id !== "q"));
    await clean(p, "Hỏi"); await p.fill("#q", "giá thép là bao nhiêu"); await p.press("#q", "Enter"); await p.waitForFunction(() => /14\.200/.test(document.body.innerText));
    check("Hỏi: thấy cả câu hỏi lẫn câu trả lời", await p.evaluate(() => { const r = document.querySelector("#answer").getBoundingClientRect(); return /giá thép là bao nhiêu/.test(document.querySelector("#hoi-body").innerText) && r.top > 50 && r.bottom < document.querySelector("#askdock").getBoundingClientRect().top; }));
    await clean(p, "Trả lời");
    await tab("nap"); await clean(p, "Nạp trống"); check("Nạp trống: chưa bày nút lưu", !(await p.isVisible("#perms")));
    const mic = await box(p, "#mic"); await p.fill("#text", "Mai 9h gặp anh Nam ở kho B"); await p.evaluate(() => document.activeElement.blur()); await p.waitForTimeout(120);
    await clean(p, "Nạp có chữ"); check("Nạp có chữ: đủ 3 nút lưu", (await p.locator(".perm:visible").count()) === 3); check("Nạp: micro đứng yên khi nút lưu hiện ra", Math.abs((await box(p, "#mic")).top - mic.top) < 1);
    await p.fill("#text", ""); await tab("home"); await p.evaluate(() => document.querySelector("#h-new li").click());
    const c = await box(p, "#sheet-close"); check("Chi tiết bài dài: nút Đóng thấy ngay", c.top > h / 2 && c.bottom <= h, c); await clean(p, "Chi tiết");
    await p.context().close();
  }
  async function keyboard() {
    console.log("bàn phím");
    let p = await phone(390, 844);      // Android: trang tu co lai
    await p.tap("#q"); await p.setViewportSize({ width: 390, height: 520 }); await p.waitForTimeout(150);
    let b = await box(p, "#q"); check("Android: ô hỏi nằm ngay trên bàn phím", b.bottom <= 520 && b.bottom > 480, b); check("Android: thanh dưới nhường chỗ", !(await p.isVisible("nav.bottom")));
    await p.keyboard.type("giá thép"); check("có nút xóa chữ", await p.isVisible("#qx")); await p.tap("#qx"); check("xóa xong vẫn đang gõ", await p.evaluate(() => document.activeElement.id === "q" && !document.querySelector("#q").value));
    await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(150); check("Android: tắt bàn phím bằng nút Quay lại thì thanh dưới hiện lại", await p.isVisible("nav.bottom"));
    await p.context().close();
    p = await phone(390, 844, true);
    await p.tap("#q"); await p.evaluate(() => { visualViewport.height = 508; visualViewport.dispatchEvent(new Event("resize")); }); await p.waitForTimeout(150);
    b = await box(p, "#q"); check("iPhone: ô hỏi nằm ngay trên bàn phím", b.bottom <= 508 && b.bottom > 468, b);
    await p.evaluate(() => { document.activeElement.blur(); visualViewport.height = 844; visualViewport.dispatchEvent(new Event("resize")); }); await p.waitForTimeout(150);
    check("iPhone: tắt bàn phím thì về chỗ cũ", (await box(p, "#q")).bottom > 700 && await p.isVisible("nav.bottom")); await p.context().close();
  }
  async function back() {
    console.log("nút Quay lại");
    const p = await phone(390, 844), at = () => p.evaluate(() => [document.querySelector(".view.on").id, document.querySelector("#sheet").classList.contains("on"), (history.state && history.state.eb) || 0].join()), B = async () => { await p.evaluate(() => history.back()); await p.waitForTimeout(120); return at(); };
    let s;
    await p.tap('nav.bottom [data-v="hoi"]'); await p.fill("#q", "giá thép cuộn"); await p.press("#q", "Enter"); await p.waitForTimeout(200); await p.tap("#hoi-body .hit"); s = await at(); check("mở bài trong tab Hỏi", s === "v-hoi,true,2", s);
    s = await B(); check("lần 1: đóng bài", s === "v-hoi,false,1", s); s = await B(); check("lần 2: về Trang chủ", s === "v-home,false,0", s);
    await p.tap('nav.bottom [data-v="nap"]'); await p.tap('nav.bottom [data-v="hoi"]'); await p.tap('nav.bottom [data-v="home"]'); await p.waitForTimeout(150); s = await at(); check("tự về Trang chủ thì lịch sử sạch, bấm nữa là thoát", s === "v-home,false,0", s);
    await p.tap('nav.bottom [data-v="hoi"]'); await p.tap('nav.bottom [data-v="home"]'); await p.tap('nav.bottom [data-v="nap"]'); await p.waitForTimeout(200); s = await at(); check("bấm tab liên tiếp không lệch", s === "v-nap,false,1", s);
    await p.context().close();
  }
  await Promise.all([[320, 568], [360, 640], [390, 844], [1366, 768]].map((a) => walk(...a)).concat(keyboard(), back()));
  check("không có lỗi JavaScript", !errs.length, errs);
  await br.close(); srv.close(); console.log(bad ? "\nHỎNG " + bad + " chỗ" : "\nĐạt hết"); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
