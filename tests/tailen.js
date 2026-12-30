// Gui nhieu file: tai lai trang giua chung khong mat file, khong gui trung, thay ro tung file da len hay chua.
// Chay: node tests/tailen.js   (can playwright; may chu va file deu bia)
"use strict";
const { chromium } = require("playwright"), http = require("http"), fs = require("fs"), path = require("path"), ROOT = path.join(__dirname, "..");
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
let got = [], mode = () => "";
const srv = http.createServer((q, r) => {
  if (q.method === "POST") { let b = ""; q.on("data", (c) => b += c); q.on("end", () => {
    const o = JSON.parse(b), say = (x) => r.end(JSON.stringify(x));
    if (o.action === "phone_save") {
      const how = mode(o.item, got.length);
      if (how === "ban") return r.end("<html>Service busy</html>");
      if (how === "tu choi") return say({ ok: false, error: "File bị hỏng" });
      got.push(o.item);
      if (how === "treo") return;      // Google da nhan nhung dien thoai chua kip biet
      return setTimeout(() => say({ ok: true }), 150);
    }
    if (o.action === "phone_pending") return say({ ok: true, pending: got.length, version: 16 });
    if (o.action === "phone_index") return say({ ok: true, updated: "2026-12-29T01:00:00Z", data: JSON.stringify({ items: [], ket: "" }),
      pend: { names: got.map((g) => "p" + g.qid), items: got.map((g) => ({ name: "p" + g.qid, qid: g.qid, u: 1, perm: g.perm, text: g.text || "", title: g.title || "", created: "2026-12-30T01:00:00Z" })), left: 0, remind: 1 } });
    say({ ok: true, items: [], open: [] });
  }); return; }
  const f = path.join(ROOT, q.url.split(/[?#]/)[0] === "/" ? "index.html" : q.url.split(/[?#]/)[0]);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.statusCode = 404; return r.end(); }
  r.setHeader("content-type", { ".html": "text/html", ".js": "text/javascript", ".png": "image/png" }[path.extname(f)] || "application/json"); r.end(fs.readFileSync(f));
});
let bad = 0;
function check(name, ok, extra) { if (!ok) bad++; console.log((ok ? "  đạt  " : "  HỎNG ") + name + (ok || extra === undefined ? "" : "  [" + JSON.stringify(extra) + "]")); }
const txt = (n) => ({ name: "bien-ban-" + n + ".txt", mimeType: "text/plain", buffer: Buffer.from("Biên bản mẫu số " + n + ": kho mẫu nhận " + n * 37 + " thùng hàng, xe mẫu đã rời kho.") });
(async () => {
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  const url = "http://127.0.0.1:" + srv.address().port + "/", br = await chromium.launch(), errs = [];
  const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block", locale: "vi-VN" }), p = await ctx.newPage();
  p.on("pageerror", (e) => errs.push(e.message)); await p.route(/fonts\.g/, (r) => r.abort());
  await p.addInitScript((c) => { if (!localStorage.getItem("ebrain-cfg")) localStorage.setItem("ebrain-cfg", JSON.stringify(c)); }, { u: url + "api", d: "may-thu" });
  const say = (s) => p.waitForFunction((s) => document.querySelector("#ups-head").innerText.includes(s), s, { timeout: 15000 });
  const rows = () => p.evaluate(() => [...document.querySelectorAll("#ups-list li")].map((li) => li.querySelector(".nm b").innerText + ": " + li.querySelector(".st").innerText));
  const left = () => p.evaluate(() => new Promise((ok) => { const r = indexedDB.open("ebrain-up"); r.onsuccess = () => { const x = r.result.transaction(["f", "b"]), a = x.objectStore("f").count(), b = x.objectStore("b").count(); x.oncomplete = () => { r.result.close(); ok([a.result, b.result]); }; }; }));
  const pick = async (list) => { await p.setInputFiles("#fileinput", list); await p.waitForFunction((n) => document.querySelectorAll("#files .chip").length === n, list.length); await p.waitForTimeout(300); };

  console.log("chọn file rồi tải lại trang, chưa bấm lưu");
  await p.goto(url); await p.click('nav.bottom [data-v="nap"]');
  await pick([txt(1), txt(2), txt(3), txt(4), { name: "IMG_1.png", mimeType: "image/png", buffer: PNG }]); await p.fill("#text", "kệ hàng khu C");
  await p.reload(); await p.waitForFunction(() => document.querySelectorAll("#files .chip").length === 5, null, { timeout: 15000 });
  check("còn đủ 5 file, chữ đang gõ và tab Nạp", await p.evaluate(() => document.querySelector("#text").value === "kệ hàng khu C" && document.querySelector(".view.on").id === "v-nap"));

  console.log("tải lại trang khi đang gửi");
  mode = (it, n) => n === 1 ? "treo" : "";
  await p.click('[data-perm="private"]'); await say("Đã gửi 1/5");
  let r = await rows();
  check("thấy rõ từng file: 1 đã gửi, 1 đang gửi, 3 đang chờ", ["Đã gửi ✓", "Đang gửi", "Đang chờ", "Đang chờ", "Đang chờ"].every((s, i) => r[i].endsWith(s)), r);
  check("ô nạp trống lại, chọn file tiếp được", await p.evaluate(() => !document.querySelector("#text").value && !document.querySelector("#files .chip")));
  await p.waitForTimeout(300); mode = () => ""; await p.reload(); await say("Đã gửi hết 5 file");
  check("đủ 5 mục, không mục nào gửi hai lần", got.length === 5 && new Set(got.map((g) => g.qid)).size === 5, got.map((g) => g.file_name || g.title));
  check("tải lại xong ở lại tab Nạp để thấy tiến độ", await p.evaluate(() => document.querySelector(".view.on").id === "v-nap"));
  check("gửi xong thì xóa bản giữ tạm", (await left())[1] === 0, await left());
  await p.reload(); await p.waitForTimeout(800); check("lần mở sau danh sách đã dọn", !(await p.isVisible("#ups")) && String(await left()) === "0,0", await left());

  console.log("có file lỗi, Google bận, mất mạng");
  got = []; let kick = 0;
  mode = (it) => { const n = /số (\d)/.exec(it.text || ""); return n && n[1] === "6" ? "tu choi" : n && n[1] === "7" && !kick++ ? "ban" : ""; };
  await p.click('nav.bottom [data-v="nap"]'); await pick([txt(6), txt(7), txt(8)]); await p.click('[data-perm="private"]');
  await p.waitForFunction(() => /Chưa gửi được/.test(document.querySelector("#ups-list").innerText) && /Đã gửi ✓/.test(document.querySelector("#ups-list").innerText));
  r = await rows(); check("file lỗi nằm trên cùng, file khác vẫn đi tiếp", /bien-ban-6.*Chưa gửi được/.test(r[0]) && r.some((x) => /bien-ban-8.*Đã gửi/.test(x)), r);
  await p.evaluate(() => dispatchEvent(new Event("online"))); await say("Đã gửi 2/3"); check("Google bận thì tự gửi lại", true);
  mode = () => ""; await p.tap("[data-again]"); await say("Đã gửi hết 3 file"); check("bấm Thử lại thì gửi được", got.length === 3, got.length);
  await ctx.setOffline(true); await pick([txt(9)]); await p.click('[data-perm="private"]'); await p.waitForFunction(() => /Chưa có mạng/.test(document.querySelector("#ups-tip").innerText));
  check("mất mạng: file nằm chờ, không báo lỗi", /Đang chờ/.test((await rows()).join()), await rows());
  await ctx.setOffline(false); await say("Đã gửi 1 file"); check("có mạng thì tự gửi", got.length === 4, got.length);

  console.log("gửi trùng file");
  const again = { ...txt(9), name: "doi-ten-khac.txt" };
  await pick([again, txt(10)]); await p.click('[data-perm="private"]'); await say("1 file trùng");
  await p.waitForFunction(() => /bien-ban-10[^]*Đã gửi ✓/.test(document.querySelector("#ups-list").innerText));
  r = await rows(); check("file đã gửi, đổi tên vẫn bị chặn; file mới vẫn đi", /doi-ten-khac.*Trùng/.test(r[0]) && got.length === 5, [r, got.length]);
  check("báo rõ trùng với mục nào", await p.evaluate(() => /bien-ban-9/.test(document.querySelector("#ups-list .why").innerText)));
  await p.reload(); await say("1 file trùng"); check("tải lại trang không tự gửi file trùng", got.length === 5, got.length);
  await p.click('nav.bottom [data-v="nap"]'); await p.tap("[data-again]"); await say("Đã gửi"); await p.waitForFunction(() => !/Trùng/.test(document.querySelector("#ups-list").innerText) && /doi-ten[^]*Đã gửi ✓/.test(document.querySelector("#ups-list").innerText));
  check("bấm Vẫn gửi thì gửi, có đánh dấu", got.length === 6 && got[5].again === "1", got.length);
  got = []; await p.evaluate(() => localStorage.removeItem("ebrain-hash"));      // may tinh da nhan: ban ke trong ket se chan (thu o kho chinh)
  await pick([txt(9)]); await p.click('[data-perm="private"]'); await p.waitForFunction(() => /bien-ban-9[^]*Đã gửi ✓/.test(document.querySelector("#ups-list").innerText)); check("mục cũ không còn thì gửi lại được", got.length === 1, got.length);

  check("không có lỗi JavaScript", !errs.length, errs);
  await br.close(); srv.close(); srv.closeAllConnections(); console.log(bad ? "\nHỎNG " + bad + " chỗ" : "\nĐạt hết"); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
