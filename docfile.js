// eBrain (J80) – doc chu trong Word / Excel / CSV / PDF ngay tren trinh duyet, khong thu vien ngoai, khong gui file di dau.
// Ban goc: src/ebrain/sources.py (docx, xlsx, csv, doc: ra chu GIONG HET may tinh) va src/ebrain/chunker.py (split).
// PDF: tu viet; PDF chi co hinh (scan) -> scan = so trang, de AI doc. Chay duoc ca trong node (tests/docfile_client.js).
// Khong dung lookbehind trong bieu thuc: iPhone cu khong hieu.
(function (root) {
  "use strict";
  var MAX_XML = 50e6, MAX_TABLE = 80000, MIN_PART = 400;

  function fail(code) { var e = new Error(code); e.code = code; return e; }
  function latin(b) { var s = "", i; for (i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768)); return s; }
  function utf8(b) { return new TextDecoder("utf-8").decode(b); }
  function flat(s) { return s.split("\n").join(" "); }

  // ---------------------------------------------------------------- giai nen deflate (zip, PDF)
  var LB = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  var LE = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  var DB = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  var DE = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  var ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15], FIXED = null;
  function huff(len, off, n) {      // bang tra: (ky hieu << 4) | so bit
    var max = 0, count = new Uint16Array(16), next = new Uint16Array(16), code = 0, i, k, l, c, r;
    for (i = 0; i < n; i++) { l = len[off + i]; count[l]++; if (l > max) max = l; }
    count[0] = 0;
    for (i = 1; i <= max; i++) { code = (code + count[i - 1]) << 1; next[i] = code; }
    var t = new Uint16Array(1 << max);
    for (i = 0; i < n; i++) {
      l = len[off + i]; if (!l) continue;
      for (c = next[l]++, r = 0, k = 0; k < l; k++) { r = (r << 1) | (c & 1); c >>= 1; }
      for (; r < 1 << max; r += 1 << l) t[r] = (i << 4) | l;
    }
    return { t: t, b: max };
  }
  function inflate(src, pos, limit) {      // hong giua chung -> tra phan da giai duoc (PDF hay bi cut duoi)
    var out = new Uint8Array(Math.max(1024, Math.min(src.length * 4, 1 << 24))), o = 0, bit = 0, nb = 0, n = src.length, fin = 0;
    function need(k) { while (nb < k) { if (pos > n + 4) throw fail("cut"); bit |= (pos < n ? src[pos] : 0) << nb; pos++; nb += 8; } }
    function bits(k) { if (!k) return 0; need(k); var v = bit & ((1 << k) - 1); bit >>>= k; nb -= k; return v; }
    function sym(h) { need(h.b); var e = h.t[bit & ((1 << h.b) - 1)], l = e & 15; if (!l) throw fail("bad"); bit >>>= l; nb -= l; return e >> 4; }
    function room(k) {
      if (o + k > limit) throw fail("too_large");
      if (o + k <= out.length) return;
      var g = new Uint8Array(Math.max(out.length * 2, o + k)); g.set(out.subarray(0, o)); out = g;
    }
    try {
      while (!fin) {
        fin = bits(1);
        var type = bits(2), i, l, d, s, lit, dist;
        if (type === 0) {
          pos -= nb >> 3; bit = nb = 0;
          l = src[pos] | (src[pos + 1] << 8); pos += 4;
          if (pos + l > n) l = Math.max(0, n - pos);
          room(l); out.set(src.subarray(pos, pos + l), o); o += l; pos += l;
          if (pos >= n && !fin) throw fail("cut");
          continue;
        }
        if (type === 3) throw fail("bad");
        if (type === 1) {
          if (!FIXED) {
            var fl = new Uint8Array(320);
            for (i = 0; i < 288; i++) fl[i] = i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8;
            for (i = 288; i < 320; i++) fl[i] = 5;
            FIXED = [huff(fl, 0, 288), huff(fl, 288, 32)];
          }
          lit = FIXED[0]; dist = FIXED[1];
        } else {
          var hl = bits(5) + 257, hd = bits(5) + 1, hc = bits(4) + 4, cl = new Uint8Array(19), ls = new Uint8Array(hl + hd + 140);
          for (i = 0; i < hc; i++) cl[ORDER[i]] = bits(3);
          var ch = huff(cl, 0, 19);
          for (i = 0; i < hl + hd;) {
            s = sym(ch);
            if (s < 16) { ls[i++] = s; continue; }
            var v = s === 16 ? ls[i - 1] : 0, rep = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7);
            while (rep--) ls[i++] = v;
          }
          lit = huff(ls, 0, hl); dist = huff(ls, hl, hd);
        }
        for (;;) {
          s = sym(lit);
          if (s < 256) { if (o >= out.length) room(1); out[o++] = s; continue; }
          if (s === 256) break;
          s -= 257; l = LB[s] + bits(LE[s]);
          s = sym(dist); d = DB[s] + bits(DE[s]);
          if (d > o) throw fail("bad");
          room(l);
          for (; l--; o++) out[o] = out[o - d];
        }
      }
    } catch (e) { if (e.code === "too_large") throw e; if (!e.code) throw e; }
    return out.subarray(0, o);
  }

  // ---------------------------------------------------------------- zip
  function unzip(b) {
    var v = new DataView(b.buffer, b.byteOffset, b.length), e = b.length - 22, files = Object.create(null);
    while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw fail("not_zip");
    var p = v.getUint32(e + 16, true), n = v.getUint16(e + 10, true);
    for (; n--; ) {
      if (v.getUint32(p, true) !== 0x02014b50) throw fail("not_zip");
      var nl = v.getUint16(p + 28, true);
      files[utf8(b.subarray(p + 46, p + 46 + nl))] = { m: v.getUint16(p + 10, true), cs: v.getUint32(p + 20, true), us: v.getUint32(p + 24, true), o: v.getUint32(p + 42, true) };
      p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
    return function (name) {      // -> chu, hoac null neu khong co
      var f = files[name];
      if (!f) return null;
      if (f.us > MAX_XML) throw fail("too_large");
      var s = f.o + 30 + v.getUint16(f.o + 26, true) + v.getUint16(f.o + 28, true), d = b.subarray(s, s + f.cs);
      if (f.m === 8) d = inflate(d, 0, MAX_XML); else if (f.m) throw fail("not_zip");
      if (d.length !== f.us) throw fail("not_zip");
      return utf8(d);
    };
  }

  // ---------------------------------------------------------------- xml: cay don gian {t: ten, a: thuoc tinh, x: chu truoc con dau, c: con}
  var NS = { "http://schemas.openxmlformats.org/wordprocessingml/2006/main": "w", "http://schemas.openxmlformats.org/spreadsheetml/2006/main": "x",
             "http://schemas.openxmlformats.org/officeDocument/2006/relationships": "r" };
  var ENT = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
  function ent(s) {
    return s.indexOf("&") < 0 ? s : s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, function (m, h, d, n) { return h ? String.fromCodePoint(parseInt(h, 16)) : d ? String.fromCodePoint(+d) : ENT[n] || m; });
  }
  function xml(s) {
    var pre = Object.create(null), top = { t: "", a: "", x: "", c: [] }, stack = [top], cur = top, last = 0, m;
    s = s.replace(/\r\n?/g, "\n");
    s.replace(/\sxmlns(?::([\w.-]+))?\s*=\s*(?:"([^"]*)"|'([^']*)')/g, function (_, p, a, b) { pre[p || ""] = NS[a || b] || "?" + (p || ""); return ""; });
    function name(q, attr) { var i = q.indexOf(":"); return i < 0 ? (attr ? q : (pre[""] ? pre[""] + ":" : "") + q) : (pre[q.slice(0, i)] || q.slice(0, i)) + ":" + q.slice(i + 1); }
    var re = /<(?:!--[\s\S]*?--|!\[CDATA\[([\s\S]*?)\]\]|\?[\s\S]*?\?|![^>]*|(\/?)([^\s\/>]+)([^>"']*(?:(?:"[^"]*"|'[^']*')[^>"']*)*))>/g;
    while ((m = re.exec(s))) {
      if (m.index > last && !cur.c.length) cur.x += ent(s.slice(last, m.index));
      last = re.lastIndex;
      if (m[1] !== undefined) { if (!cur.c.length) cur.x += m[1]; continue; }
      if (!m[3]) continue;
      if (m[2]) { if (stack.length < 2) throw fail("bad_xml"); stack.pop(); cur = stack[stack.length - 1]; continue; }
      var self = m[4].charAt(m[4].length - 1) === "/", el = { t: name(m[3]), a: m[4], x: "", c: [], name: name };
      cur.c.push(el);
      if (!self) { stack.push(el); cur = el; }
    }
    if (stack.length !== 1 || !top.c.length) throw fail("bad_xml");
    return top.c[top.c.length - 1];
  }
  function attr(el, want) {
    var re = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g, m;
    while ((m = re.exec(el.a))) if (el.name(m[1], true) === want) return ent(m[2] !== undefined ? m[2] : m[3]).replace(/[\t\n]/g, " ");
    return "";
  }
  function kid(el, t) { for (var i = 0; i < el.c.length; i++) if (el.c[i].t === t) return el.c[i]; return null; }
  function each(el, f) { f(el); for (var i = 0; i < el.c.length; i++) each(el.c[i], f); }

  // ---------------------------------------------------------------- docx (giong sources.docx_text)
  function docx(b) {
    var s;
    try { s = unzip(b)("word/document.xml"); if (s === null) throw fail("no"); s = xml(s); }
    catch (e) { throw fail(e.code === "too_large" ? "docx_too_large" : "docx_unreadable"); }
    var body = kid(s, "w:body"), out = [];
    if (body) blocks(body, out);
    return out.join("\n\n");
  }
  function blocks(box, out) {
    box.c.forEach(function (el) {
      if (el.t === "w:p") { var p = para(el); if (p) out.push(p); }
      else if (el.t === "w:tbl") { var r = table(el); if (r.length) out.push(r.join("\n")); }
      else if (el.t !== "w:sectPr") blocks(el, out);
    });
  }
  function runs(el) {
    var s = "";
    each(el, function (n) { if (n.t === "w:t") s += n.x; else if (n.t === "w:tab") s += "\t"; else if (n.t === "w:br" || n.t === "w:cr") s += "\n"; });
    return s.trim();
  }
  function para(p) {
    var text = runs(p), pr = kid(p, "w:pPr"), style = "", m;
    if (!text) return "";
    if (pr) {
      var ps = kid(pr, "w:pStyle");
      if (ps) style = attr(ps, "w:val").toLowerCase();
      if (kid(pr, "w:numPr")) return "- " + flat(text);
    }
    if ((m = /^heading\s*([1-6])$/.exec(style))) return "#######".slice(0, +m[1] + 1) + " " + flat(text);
    return style === "title" ? "## " + flat(text) : text;
  }
  function table(tbl) {
    var rows = [];
    each(tbl, function (tr) {
      if (tr.t !== "w:tr") return;
      var cells = tr.c.filter(function (c) { return c.t === "w:tc"; }).map(function (c) { return flat(runs(c)).split("|").join("/"); });
      if (cells.some(Boolean)) rows.push("| " + cells.join(" | ") + " |");
    });
    if (rows.length > 1) rows.splice(1, 0, "|" + new Array(rows[0].split("|").length - 1).join(" --- |"));
    return rows;
  }

  // ---------------------------------------------------------------- xlsx, csv (giong sources.xlsx_text, csv_text)
  function rowsMd(rows) {
    var clean = rows.map(function (r) { return r.map(function (c) { return String(c == null ? "" : c).replace(/[\r\n]/g, " ").split("|").join("/").trim(); }); });
    while (clean.length && !clean[clean.length - 1].some(Boolean)) clean.pop();
    if (!clean.length) return "";
    var n = clean.reduce(function (a, r) { return Math.max(a, r.length); }, 0), out = [], total = 0, i, j, line;
    for (i = 0; i < clean.length; i++) {
      for (line = "| ", j = 0; j < n; j++) line += (j ? " | " : "") + (clean[i][j] || "");
      line += " |"; total += line.length + 1;
      if (total > MAX_TABLE && i > 0) { out.push("| … (bảng dài, đã cắt bớt) |"); break; }
      out.push(line);
      if (!i) { for (line = "| ", j = 0; j < n; j++) line += (j ? " | " : "") + "---"; out.push(line + " |"); }
    }
    return out.join("\n");
  }
  function texts(el) { var s = ""; each(el, function (n) { if (n.t === "x:t") s += n.x; }); return s; }
  function xlsx(b) {
    try {
      var get = unzip(b), ss = get("xl/sharedStrings.xml"), shared = ss === null ? [] : xml(ss).c.map(texts), rels = Object.create(null), list = [], out = [];
      var wb = get("xl/workbook.xml"), rl = get("xl/_rels/workbook.xml.rels");
      if (wb === null) throw fail("no");
      if (rl !== null) xml(rl).c.forEach(function (r) { rels[attr(r, "Id")] = attr(r, "Target"); });
      var box = kid(xml(wb), "x:sheets");
      (box ? box.c : []).forEach(function (sh) {
        var t = rels[attr(sh, "r:id")];
        if (t) list.push([attr(sh, "name") || "Sheet", t.indexOf("xl/") === 0 ? t : "xl/" + t.replace(/^\/+/, "")]);
      });
      list.forEach(function (sh) {
        var s = get(sh[1]), md = s === null ? "" : rowsMd(sheet(kid(xml(s), "x:sheetData"), shared));
        if (md) out.push(list.length > 1 ? "## " + sh[0] + "\n\n" + md : md);
      });
      return out.join("\n\n");
    } catch (e) { throw fail(e.code === "too_large" ? "xlsx_too_large" : "xlsx_unreadable"); }
  }
  function sheet(data, shared) {
    var rows = [], total = 0, i, j;
    for (i = 0; data && i < data.c.length; i++) {
      if (data.c[i].t !== "x:row") continue;
      var cells = [], cs = data.c[i].c;
      for (j = 0; j < cs.length; j++) {
        if (cs[j].t !== "x:c") continue;
        for (var ref = attr(cs[j], "r"), n = 0, k = 0; /[A-Za-z]/.test(ref.charAt(k)); k++) n = n * 26 + ref.toUpperCase().charCodeAt(k) - 64;
        while (cells.length < n - 1) cells.push("");
        cells.push(cell(cs[j], shared));
      }
      rows.push(cells);
      total += cells.reduce(function (a, x) { return a + x.length; }, 0);
      if (total > MAX_TABLE) break;
    }
    return rows;
  }
  function cell(c, shared) {
    var t = attr(c, "t") || "n", v, raw;
    if (t === "inlineStr") { v = kid(c, "x:is"); return v ? texts(v) : ""; }
    v = kid(c, "x:v"); raw = v ? v.x : "";
    if (raw === "") return "";
    if (t === "s") return shared[parseInt(raw, 10)] || "";
    return t === "b" ? (raw.trim() === "1" ? "TRUE" : "FALSE") : raw;
  }
  function csv(b) {
    var s = utf8(b), head = s.slice(0, 4000), sep = head.split(";").length > head.split(",").length ? ";" : ",";
    var rows = [], row = [], f = "", q = 0, i, c;      // q: 1 = dang trong ngoac kep, 2 = vua dong ngoac
    function endRow() { if (row.length || f || q) { row.push(f); } rows.push(row); row = []; f = ""; q = 0; }
    for (i = 0; i < s.length; i++) {
      c = s.charAt(i);
      if (q === 1) { if (c !== '"') f += c; else if (s.charAt(i + 1) === '"') { f += c; i++; } else q = 2; }
      else if (c === sep) { row.push(f); f = ""; q = 3; }
      else if (c === "\n" || c === "\r") { if (c === "\r" && s.charAt(i + 1) === "\n") i++; endRow(); }
      else if (c === '"' && !f && q !== 2) q = 1;
      else { f += c; if (q === 3) q = 0; }
    }
    if (row.length || f || q) endRow();
    return rowsMd(rows);
  }

  // ---------------------------------------------------------------- doc: Word doi cu (nhi phan), lay bang manh chu (piece table)
  function doc(b) {
    var v = new DataView(b.buffer, b.byteOffset, b.length), dir = Object.create(null), i, p;
    try {
      if (v.getUint32(0, true) !== 0xe011cfd0) throw fail("no");
      var big = 1 << v.getUint16(30, true), small = 1 << v.getUint16(32, true), fat = [], list = [], END = 0xfffffff0, s;
      for (i = 0; i < 109; i++) { s = v.getUint32(76 + i * 4, true); if (s < END) list.push(s); }
      for (s = v.getUint32(68, true); s < END;) { p = (s + 1) * big; for (i = 0; i < big / 4 - 1; i++) { var x = v.getUint32(p + i * 4, true); if (x < END) list.push(x); } s = v.getUint32(p + big - 4, true); }
      list.forEach(function (sec) { for (var k = 0; k < big / 4; k++) fat.push(v.getUint32((sec + 1) * big + k * 4, true)); });
      var chain = function (sec, table, size, read) { var parts = [], n = 0; while (sec < END && n++ < 200000) { parts.push(read(sec)); sec = table[sec]; } var o = new Uint8Array(parts.length * size); parts.forEach(function (x, k) { o.set(x, k * size); }); return o; };
      var sect = function (sec) { return b.subarray((sec + 1) * big, (sec + 2) * big); };
      var d = chain(v.getUint32(48, true), fat, big, sect), dv = new DataView(d.buffer);
      for (p = 0; p + 128 <= d.length; p += 128) {
        var nl = dv.getUint16(p + 64, true), nm = "";
        for (i = 0; i < nl - 2; i += 2) nm += String.fromCharCode(dv.getUint16(p + i, true));
        if (nm) dir[nm] = [dv.getUint32(p + 116, true), dv.getUint32(p + 120, true)];
      }
      var rootE = dir["Root Entry"], mini = chain(rootE[0], fat, big, sect), mf = chain(v.getUint32(60, true), fat, big, sect), mv = new DataView(mf.buffer), mfat = [];
      for (i = 0; i + 4 <= mf.length; i += 4) mfat.push(mv.getUint32(i, true));
      var stream = function (name) {
        var e = dir[name]; if (!e) throw fail("no");
        return (e[1] < v.getUint32(56, true) ? chain(e[0], mfat, small, function (k) { return mini.subarray(k * small, (k + 1) * small); }) : chain(e[0], fat, big, sect)).slice(0, e[1]);
      };
      var w = stream("WordDocument"), wv = new DataView(w.buffer), flags = wv.getUint16(10, true);
      if (flags & 0x100) throw fail("doc_encrypted");
      var t = stream(flags & 0x200 ? "1Table" : "0Table"), tv = new DataView(t.buffer), left = wv.getUint32(0x4c, true), out = "";
      for (p = wv.getUint32(0x1a2, true); t[p] === 1;) p += 3 + tv.getUint16(p + 1, true);
      if (t[p] !== 2) throw fail("no");
      var n = (tv.getUint32(p + 1, true) - 4) / 12, cp = p + 5, pcd = cp + (n + 1) * 4, w1252 = new TextDecoder("windows-1252"), w16 = new TextDecoder("utf-16le");
      for (i = 0; i < n && left > 0; i++) {
        var len = Math.min(left, tv.getUint32(cp + i * 4 + 4, true) - tv.getUint32(cp + i * 4, true)), fc = tv.getUint32(pcd + i * 8 + 2, true);
        out += fc & 0x40000000 ? w1252.decode(w.subarray((fc & 0x3fffffff) / 2, (fc & 0x3fffffff) / 2 + len)) : w16.decode(w.subarray(fc, fc + len * 2));
        left -= len;
      }
      return cleanDoc(out);
    } catch (e) { throw fail(e.code === "doc_encrypted" ? e.code : "doc_unreadable"); }
  }
  function cleanDoc(t) {
    var out = "", depth = [], i, c;      // truong: \x13 ma lenh \x14 ket qua \x15 -> chi giu ket qua
    for (i = 0; i < t.length; i++) {
      c = t.charCodeAt(i);
      if (c === 0x13) depth.push(1); else if (c === 0x14) depth[depth.length - 1] = 0; else if (c === 0x15) depth.pop();
      else if (depth.indexOf(1) < 0) out += t.charAt(i);
    }
    return out.replace(/\x07/g, "\r\x07").replace(/\r\n?/g, "\n").replace(/\x07/g, "\t").replace(/[\x0b\x0c]/g, "\n").replace(/[\x00-\x08\x0e-\x1f]/g, "")
      .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  }

  // ---------------------------------------------------------------- pdf
  function isDict(x) { return !!x && typeof x === "object" && Object.getPrototypeOf(x) === null; }
  var EOF = { op: "" };
  function lexer(s, p, refs) {
    var REF = /\s+\d+\s+R(?![A-Za-z0-9])/y;
    function ws() {
      for (;;) {
        var c = s.charCodeAt(p);
        if (c === 37) while (p < s.length && s.charCodeAt(p) !== 10 && s.charCodeAt(p) !== 13) p++;
        else if (c === 32 || c === 10 || c === 13 || c === 9 || c === 12 || c === 0) p++;
        else return c;
      }
    }
    function plain(c) { return !(c === 32 || c === 10 || c === 13 || c === 9 || c === 12 || c === 0 || c === 40 || c === 41 || c === 60 || c === 62 || c === 91 || c === 93 || c === 123 || c === 125 || c === 47 || c === 37); }
    function word() { var a = p; while (p < s.length && plain(s.charCodeAt(p))) p++; return s.slice(a, p); }
    function str() {
      var o = "", depth = 1, c, m; p++;
      while (p < s.length) {
        c = s.charAt(p++);
        if (c === "\\") {
          c = s.charAt(p++);
          if (c >= "0" && c <= "7") { m = c; while (m.length < 3 && s.charAt(p) >= "0" && s.charAt(p) <= "7") m += s.charAt(p++); o += String.fromCharCode(parseInt(m, 8) & 255); }
          else if (c === "\r") { if (s.charAt(p) === "\n") p++; }
          else if (c !== "\n") o += { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" }[c] || c;
          continue;
        }
        if (c === "(") depth++; else if (c === ")" && !--depth) break;
        o += c;
      }
      return o;
    }
    function hex() { var e = s.indexOf(">", p), h = s.slice(p + 1, e < 0 ? s.length : e).replace(/[^0-9a-f]/gi, ""), o = "", i; p = e < 0 ? s.length : e + 1; if (h.length % 2) h += "0"; for (i = 0; i < h.length; i += 2) o += String.fromCharCode(parseInt(h.substr(i, 2), 16)); return o; }
    function read() {
      var c = ws(), a, k, v;
      if (c !== c) return EOF;
      if (c === 47) { p++; a = word(); return "/" + (a.indexOf("#") < 0 ? a : a.replace(/#([0-9a-f]{2})/gi, function (m, h) { return String.fromCharCode(parseInt(h, 16)); })); }
      if (c === 40) return { s: str() };
      if (c === 60) {
        if (s.charCodeAt(p + 1) !== 60) return { s: hex() };
        for (p += 2, a = Object.create(null); ;) {
          k = read(); if (k === EOF || k.op === ">>") return a;
          if (typeof k !== "string") continue;
          v = read(); if (v === EOF || (v && v.op === ">>")) return a;
          a[k.slice(1)] = v;
        }
      }
      if (c === 91) { for (p++, a = []; ;) { v = read(); if (v === EOF || (v && v.op === "]")) return a; a.push(v); } }
      if (c === 62 && s.charCodeAt(p + 1) === 62) { p += 2; return { op: ">>" }; }
      if (!plain(c)) { p++; return { op: String.fromCharCode(c) }; }
      if ((c >= 48 && c <= 57) || c === 43 || c === 45 || c === 46) {
        a = word(); v = parseFloat(a);
        if (refs && /^\d+$/.test(a)) { REF.lastIndex = p; if (REF.test(s)) { p = REF.lastIndex; return { ref: v }; } }
        return v === v ? v : 0;
      }
      a = word();
      return a === "true" ? true : a === "false" ? false : a === "null" ? null : { op: a };
    }
    return { read: read, pos: function () { return p; }, seek: function (x) { p = x; }, ws: ws };
  }

  function Pdf(b) {
    var s = latin(b), at = Object.create(null), cache = Object.create(null), re = /(\d+)\s+\d+\s+obj(?![a-z])/g, m, self = this, box = [];
    if (s.slice(0, 1100).indexOf("%PDF-") < 0) throw fail("pdf_unreadable");
    if (/\/Encrypt\s*(?:\d+\s+\d+\s+R|<<)/.test(s)) throw fail("pdf_encrypted");
    while ((m = re.exec(s))) at[+m[1]] = { p: re.lastIndex };
    this.get = function (x) {      // theo tham chieu toi gia tri that
      for (var n = 0; x && x.ref !== undefined && n < 20; n++) x = obj(x.ref);
      return x === undefined || (x && x.ref !== undefined) ? null : x;
    };
    function obj(n) {
      if (n in cache) return cache[n];
      var e = at[n]; cache[n] = null;
      if (!e) return null;
      var l = lexer(e.s || s, e.p, true), v = l.read();
      if (!e.s && isDict(v)) {
        l.ws(); var q = l.pos();
        if (s.substr(q, 6) === "stream") { q += 6; if (s.charAt(q) === "\r") q++; if (s.charAt(q) === "\n") q++; v = { dict: v, at: q }; }
      }
      return (cache[n] = v && v.op !== undefined ? null : v);
    }
    this.data = function (st) {      // -> byte da giai nen, hoac null neu la kieu nen cua anh
      var len = self.get(st.dict.Length), end = st.at + len, d, i;
      if (typeof len !== "number" || !/^\s*endstream/.test(s.substr(end, 24))) { end = s.indexOf("endstream", st.at); if (end < 0) end = s.length; }
      d = b.subarray(st.at, end);
      var fs = self.get(st.dict.Filter || st.dict.F), ps = self.get(st.dict.DecodeParms || st.dict.DP);
      fs = fs == null ? [] : Array.isArray(fs) ? fs : [fs]; ps = Array.isArray(ps) ? ps : [ps];
      for (i = 0; i < fs.length; i++) {
        var f = self.get(fs[i]), parm = self.get(ps[i]);
        if (f === "/FlateDecode" || f === "/Fl") d = predict(inflate(d, (d[0] & 15) === 8 && !((d[0] * 256 + d[1]) % 31) ? 2 : 0, 80e6), parm);
        else if (f === "/LZWDecode" || f === "/LZW") d = predict(lzw(d, parm && parm.EarlyChange === 0 ? 0 : 1), parm);
        else if (f === "/ASCII85Decode" || f === "/A85") d = a85(d);
        else if (f === "/ASCIIHexDecode" || f === "/AHx") { var h = lexer("<" + latin(d) + ">", 0).read().s; d = Uint8Array.from(h, function (c) { return c.charCodeAt(0); }); }
        else return null;
      }
      return d;
    };
    // doi tuong nam trong ObjStm: cai nao ghi sau trong file thi thang
    Object.keys(at).forEach(function (n) { if (s.substr(at[n].p, 500).indexOf("/ObjStm") >= 0) box.push(+n); });
    box.sort(function (x, y) { return at[x].p - at[y].p; }).forEach(function (n) {
      var where = at[n].p, st = obj(n), d = st && st.dict && self.data(st);
      if (!d) return;
      var t = latin(d), l = lexer(t, 0), count = self.get(st.dict.N), first = self.get(st.dict.First), i, num, off;
      for (i = 0; i < count; i++) {
        num = l.read(); off = l.read();
        if (typeof num !== "number" || typeof off !== "number") break;
        if (!at[num] || at[num].p0 === undefined && at[num].p < where || at[num].p0 < where) { at[num] = { s: t, p: first + off, p0: where }; delete cache[num]; }
      }
    });
    var roots = s.match(/\/Root\s+\d+\s+\d+\s+R/g) || [], cat = null;
    if (roots.length) cat = obj(+/\d+/.exec(roots[roots.length - 1])[0]);
    if (!isDict(cat) || !cat.Pages) for (m in at) { var c = obj(+m); if (isDict(c) && c.Type === "/Catalog") cat = c; }
    this.pages = [];
    var seen = Object.create(null);
    (function walk(ref, res, depth) {
      if (ref && ref.ref !== undefined) { if (seen[ref.ref]) return; seen[ref.ref] = 1; }
      var n = self.get(ref);
      if (!isDict(n) || depth > 60) return;
      res = n.Resources || res;
      if (Array.isArray(self.get(n.Kids))) self.get(n.Kids).forEach(function (k) { walk(k, res, depth + 1); });
      else self.pages.push({ d: n, res: res });
    })(isDict(cat) ? cat.Pages : null, null, 0);
    if (!self.pages.length) for (m in at) { var pg = obj(+m); if (isDict(pg) && pg.Type === "/Page") self.pages.push({ d: pg, res: pg.Resources }); }
    if (!self.pages.length) throw fail("pdf_unreadable");
    this.fonts = Object.create(null);
  }
  function predict(d, p) {
    if (!isDict(p) || !(p.Predictor >= 10)) return d;
    var bpp = Math.max(1, Math.ceil((p.Colors || 1) * (p.BitsPerComponent || 8) / 8)), w = Math.ceil((p.Columns || 1) * (p.Colors || 1) * (p.BitsPerComponent || 8) / 8), n = Math.floor(d.length / (w + 1)), o = new Uint8Array(n * w), y, x;
    for (y = 0; y < n; y++) {
      var t = d[y * (w + 1)], q = y * w;
      for (x = 0; x < w; x++) {
        var v = d[y * (w + 1) + 1 + x], a = x >= bpp ? o[q + x - bpp] : 0, u = y ? o[q + x - w] : 0, c = x >= bpp && y ? o[q + x - w - bpp] : 0;
        if (t === 1) v += a; else if (t === 2) v += u; else if (t === 3) v += (a + u) >> 1;
        else if (t === 4) { var e = a + u - c, pa = Math.abs(e - a), pb = Math.abs(e - u), pc = Math.abs(e - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? u : c; }
        o[q + x] = v;
      }
    }
    return o;
  }
  function a85(d) {
    var o = [], g = [], i, c, v, k;
    function put(n) { for (v = 0, k = 0; k < 5; k++) v = v * 85 + (k < g.length ? g[k] : 84); for (k = 0; k < n; k++) o.push(Math.floor(v / Math.pow(256, 3 - k)) & 255); g = []; }
    for (i = 0; i < d.length; i++) {
      c = d[i];
      if (c === 126) break;
      if (c === 122 && !g.length) { o.push(0, 0, 0, 0); continue; }
      if (c < 33 || c > 117) continue;
      g.push(c - 33); if (g.length === 5) put(4);
    }
    if (g.length > 1) put(g.length - 1);
    return Uint8Array.from(o);
  }
  function lzw(d, early) {
    var o = [], dict = [], bits = 9, buf = 0, nb = 0, prev = null, i, c, e;
    function reset() { dict = []; for (var k = 0; k < 256; k++) dict.push([k]); dict.push(null, null); bits = 9; prev = null; }
    reset();
    for (i = 0; i < d.length;) {
      while (nb < bits && i < d.length) { buf = ((buf << 8) | d[i++]) & 0xffffff; nb += 8; }
      if (nb < bits) break;
      c = (buf >> (nb - bits)) & ((1 << bits) - 1); nb -= bits;
      if (c === 257) break;
      if (c === 256) { reset(); continue; }
      e = dict[c] || (prev ? prev.concat(prev[0]) : null);
      if (!e) break;
      for (var k = 0; k < e.length; k++) o.push(e[k]);
      if (prev) dict.push(prev.concat(e[0]));
      prev = e;
      bits = dict.length + early > 2047 ? 12 : dict.length + early > 1023 ? 11 : dict.length + early > 511 ? 10 : 9;
    }
    return Uint8Array.from(o);
  }

  // ---- phong chu: ma -> chu + be rong
  var MARK = { grave: "\u0300", acute: "\u0301", circumflex: "\u0302", tilde: "\u0303", breve: "\u0306", dieresis: "\u0308", hookabove: "\u0309", hook: "\u0309", ring: "\u030a", caron: "\u030c", horn: "\u031b", dotbelow: "\u0323", cedilla: "\u0327", macron: "\u0304" };
  var GLYPH = { space: " ", nbspace: " ", exclam: "!", quotedbl: '"', numbersign: "#", dollar: "$", percent: "%", ampersand: "&", quotesingle: "'", parenleft: "(", parenright: ")", asterisk: "*", plus: "+", comma: ",", hyphen: "-", minus: "−", period: ".", slash: "/",
    zero: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", colon: ":", semicolon: ";", less: "<", equal: "=", greater: ">", question: "?", at: "@", bracketleft: "[", backslash: "\\", bracketright: "]", asciicircum: "^", underscore: "_",
    braceleft: "{", bar: "|", braceright: "}", asciitilde: "~", quoteleft: "‘", quoteright: "’", quotedblleft: "“", quotedblright: "”", quotesinglbase: "‚", quotedblbase: "„", endash: "–", emdash: "—", bullet: "•", ellipsis: "…", degree: "°", section: "§", copyright: "©", registered: "®", trademark: "™",
    fi: "fi", fl: "fl", ff: "ff", ffi: "ffi", ffl: "ffl", dcroat: "đ", Dcroat: "Đ", dslash: "đ", Dslash: "Đ", dong: "₫", Euro: "€", multiply: "×", divide: "÷", plusminus: "±", periodcentered: "·", middot: "·", guillemotleft: "«", guillemotright: "»", lessequal: "≤", greaterequal: "≥", notequal: "≠", arrowright: "→" };
  function glyph(n) {
    var m, i, o;
    if (n in GLYPH) return GLYPH[n];
    if (/^[A-Za-z]$/.test(n)) return n;
    if ((m = /^(?:uni|u)([0-9A-F]{4,6})(?:\.|$)/.exec(n))) return String.fromCodePoint(Math.min(parseInt(m[1], 16), 0x10ffff));
    if ((m = /^([A-Za-z])((?:grave|acute|circumflex|tilde|breve|dieresis|hookabove|hook|ring|caron|horn|dotbelow|cedilla|macron)+)$/.exec(n))) {
      for (o = m[1], i = m[2].match(/grave|acute|circumflex|tilde|breve|dieresis|hookabove|hook|ring|caron|horn|dotbelow|cedilla|macron/g); i.length;) o += MARK[i.shift()];
      return o.normalize("NFC");
    }
    return n.indexOf(".") > 0 ? glyph(n.slice(0, n.indexOf("."))) : "";
  }
  function u16(h) { h = h.replace(/\s+/g, ""); for (var o = "", i = 0; i + 4 <= h.length; i += 4) o += String.fromCharCode(parseInt(h.substr(i, 4), 16)); return h.length === 2 ? String.fromCharCode(parseInt(h, 16)) : o; }
  function cmap(t) {
    var map = Object.create(null), one = true, any = false, m, x, H = "<([0-9a-fA-F\\s]*)>\\s*", re;
    for (re = /begincodespacerange([\s\S]*?)endcodespacerange/g; (m = re.exec(t));) m[1].replace(/<([0-9a-fA-F\s]+)>/g, function (_, h) { any = true; if (h.replace(/\s/g, "").length > 2) one = false; return ""; });
    for (re = /beginbfchar([\s\S]*?)endbfchar/g; (m = re.exec(t));) for (x = new RegExp(H + H, "g"); (m.r = x.exec(m[1]));) map[parseInt(m.r[1].replace(/\s/g, ""), 16)] = u16(m.r[2]);
    for (re = /beginbfrange([\s\S]*?)endbfrange/g; (m = re.exec(t));) {
      for (x = new RegExp(H + H + "(?:<([0-9a-fA-F\\s]*)>|\\[([^\\]]*)\\])", "g"); (m.r = x.exec(m[1]));) {
        var a = parseInt(m.r[1].replace(/\s/g, ""), 16), z = Math.min(parseInt(m.r[2].replace(/\s/g, ""), 16), a + 65535), i;
        if (m.r[4] !== undefined) { var l = m.r[4].match(/<[^>]*>/g) || []; for (i = a; i <= z && l[i - a]; i++) map[i] = u16(l[i - a].slice(1, -1)); continue; }
        var d = u16(m.r[3]); if (!d) continue;
        for (i = a; i <= z; i++) map[i] = d.slice(0, -1) + String.fromCharCode(d.charCodeAt(d.length - 1) + i - a);
      }
    }
    return { map: map, one: any && one };
  }
  Pdf.prototype.font = function (ref) {
    var key = ref && ref.ref, d, f, self = this;
    if (key !== undefined && this.fonts[key]) return this.fonts[key];
    d = this.get(ref); f = { two: false, map: null, enc: null, w: Object.create(null), dw: 600, k: 0.001 };
    if (isDict(d)) {
      var tu = this.get(d.ToUnicode), raw = tu && tu.dict && this.data(tu), cm = raw ? cmap(latin(raw)) : null, enc = this.get(d.Encoding), i, j;
      f.map = cm && Object.keys(cm.map).length ? cm.map : null;
      if (d.Subtype === "/Type0") {
        var de = this.get((this.get(d.DescendantFonts) || [])[0]) || {}, W = this.get(de.W) || [];
        f.two = !(cm && cm.one); f.dw = de.DW === undefined ? 1000 : this.get(de.DW);
        if (!f.map && typeof enc === "string" && /UTF16|UCS2/.test(enc)) f.uni = true;
        for (i = 0; i < W.length;) {
          var a = this.get(W[i]), b2 = this.get(W[i + 1]);
          if (Array.isArray(b2)) { for (j = 0; j < b2.length; j++) f.w[a + j] = this.get(b2[j]); i += 2; }
          else { var ww = this.get(W[i + 2]); for (j = a; j <= b2 && j - a < 65536; j++) f.w[j] = ww; i += 3; }
        }
      } else {
        var fc = this.get(d.FirstChar) || 0, fd = this.get(d.FontDescriptor), base = isDict(enc) ? this.get(enc.BaseEncoding) : enc, all = new Uint8Array(256);
        (this.get(d.Widths) || []).forEach(function (w, n) { f.w[fc + n] = self.get(w); });
        if (isDict(fd) && this.get(fd.MissingWidth)) f.dw = this.get(fd.MissingWidth);
        if (d.Subtype === "/Type3") { var fm = this.get(d.FontMatrix); if (fm) f.k = Math.abs(this.get(fm[0])) || 0.001; }
        for (i = 0; i < 256; i++) all[i] = i;
        f.enc = new TextDecoder(base === "/MacRomanEncoding" ? "macintosh" : "windows-1252").decode(all).split("");
        if (isDict(enc) && Array.isArray(this.get(enc.Differences))) for (i = 0, j = 0; i < enc.Differences.length || (enc.Differences = this.get(enc.Differences), i < enc.Differences.length); i++) {
          var x = this.get(enc.Differences[i]);
          if (typeof x === "number") j = x; else { if (typeof x === "string") f.enc[j] = glyph(x.slice(1)); j++; }
        }
      }
    }
    if (key !== undefined) this.fonts[key] = f;
    return f;
  };

  function mul(a, b) { return [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]]; }
  Pdf.prototype.page = function (n) {      // -> { text, images, bad }
    var self = this, pg = this.pages[n], lines = [], cur = null, last = null, stat = { images: 0, bad: 0, good: 0 }, ops = 0;
    var cont = this.get(pg.d.Contents), all = "";
    (Array.isArray(cont) ? cont : [cont]).forEach(function (c) { c = self.get(c); var d = c && c.dict && self.data(c); if (d) all += latin(d) + "\n"; });
    function put(t, m, e) {      // m, e: ma tran luc bat dau / ket thuc chuoi
      var sz = Math.sqrt(m[2] * m[2] + m[3] * m[3]) || 1, len = Math.sqrt(m[0] * m[0] + m[1] * m[1]) || 1, ux = m[0] / len, uy = m[1] / len, gap = 0;
      if (last) {
        if (t === last.t && t.trim() && Math.abs(m[4] - last.x) + Math.abs(m[5] - last.y) < 0.2 * sz) return;      // chu dam gia: ve 2 lan
        var dx = m[4] - last.ex, dy = m[5] - last.ey, along = dx * ux + dy * uy, side = dx * uy - dy * ux;
        if (ux * last.ux + uy * last.uy < 0.9 || Math.abs(side) > 0.45 * Math.max(sz, last.sz)) { gap = side; cur = null; }
        else if ((along > 0.16 * sz || along < -1.5 * sz) && !/\s$/.test(cur.t) && !/^\s/.test(t)) cur.t += " ";
      }
      if (!cur) { cur = { t: "", gap: gap, sz: sz }; lines.push(cur); }
      cur.t += t;
      last = { t: t, x: m[4], y: m[5], ex: e[4], ey: e[5], ux: ux, uy: uy, sz: sz };
    }
    function run(src, res, ctm, depth) {
      var l = lexer(src, 0), args = [], st = { m: ctm, f: null, fs: 1, tc: 0, tw: 0, th: 1, tl: 0, ts: 0 }, stack = [], tm = [1, 0, 0, 1, 0, 0], tl = tm, tok, x;
      res = self.get(res) || {};
      function pick(kind, name) { var g = self.get(res[kind]); return isDict(g) ? g[String(name).slice(1)] : null; }
      function show(str) {
        var f = st.f || (st.f = self.font(null)), t = "", w = 0, step = f.two ? 2 : 1, i, c, u;
        for (i = 0; i < str.length; i += step) {
          c = f.two ? (str.charCodeAt(i) << 8) | (str.charCodeAt(i + 1) || 0) : str.charCodeAt(i);
          u = f.map && c in f.map ? f.map[c] : f.uni ? String.fromCharCode(c) : f.enc ? f.enc[c] : "";
          if (u && u !== "\ufffd" && u !== "\0") stat.good++; else { stat.bad++; u = ""; }
          t += u;
          w += (c in f.w ? f.w[c] : f.dw) * f.k * st.fs + st.tc + (c === 32 && !f.two ? st.tw : 0);
        }
        var a = mul([st.fs * st.th, 0, 0, st.fs, 0, st.ts], mul(tm, st.m));
        tm = mul([1, 0, 0, 1, w * st.th, 0], tm);
        if (t) put(t, a, mul([st.fs * st.th, 0, 0, st.fs, 0, st.ts], mul(tm, st.m)));
      }
      function td(x0, y0) { tl = mul([1, 0, 0, 1, x0, y0], tl); tm = tl; }
      while ((tok = l.read()) !== EOF) {
        if (!tok || tok.op === undefined) { args.push(tok); if (args.length > 400) args.shift(); continue; }
        if (++ops > 3e6) return;
        x = args; args = [];
        switch (tok.op) {
          case "q": stack.push(Object.assign({}, st)); break;
          case "Q": if (stack.length) st = stack.pop(); break;
          case "cm": if (x.length > 5) st.m = mul(x.slice(-6), st.m); break;
          case "BT": tm = tl = [1, 0, 0, 1, 0, 0]; break;
          case "Tf": st.f = self.font(pick("Font", x[0])); st.fs = +x[1] || 0; break;
          case "Tc": st.tc = +x[0] || 0; break;
          case "Tw": st.tw = +x[0] || 0; break;
          case "Tz": st.th = (+x[0] || 100) / 100; break;
          case "TL": st.tl = +x[0] || 0; break;
          case "Ts": st.ts = +x[0] || 0; break;
          case "Td": td(+x[0] || 0, +x[1] || 0); break;
          case "TD": st.tl = -x[1] || 0; td(+x[0] || 0, +x[1] || 0); break;
          case "Tm": if (x.length > 5) tm = tl = x.slice(-6); break;
          case "T*": td(0, -st.tl); break;
          case "Tj": if (x[0] && x[0].s !== undefined) show(x[0].s); break;
          case "'": td(0, -st.tl); if (x[0] && x[0].s !== undefined) show(x[0].s); break;
          case '"': st.tw = +x[0] || 0; st.tc = +x[1] || 0; td(0, -st.tl); if (x[2] && x[2].s !== undefined) show(x[2].s); break;
          case "TJ":
            (Array.isArray(x[0]) ? x[0] : []).forEach(function (v) { if (typeof v === "number") tm = mul([1, 0, 0, 1, -v / 1000 * st.fs * st.th, 0], tm); else if (v && v.s !== undefined) show(v.s); });
            break;
          case "BI": stat.images++; var end = src.slice(l.pos()).search(/\sEI(?=\s|$)/); l.seek(end < 0 ? src.length : l.pos() + end + 3); break;
          case "Do":
            var o = self.get(pick("XObject", x[0]));
            if (!o || !o.dict) break;
            if (o.dict.Subtype === "/Image") { stat.images++; break; }
            if (o.dict.Subtype !== "/Form" || depth > 8) break;
            var d = self.data(o), fm = self.get(o.dict.Matrix);
            if (d) run(latin(d), o.dict.Resources || res, fm ? mul(fm.map(function (v) { return self.get(v); }), st.m) : st.m, depth + 1);
        }
      }
    }
    run(all, pg.res, [1, 0, 0, 1, 0, 0], 0);
    // cach dong rong hon han binh thuong = sang doan moi
    var steps = lines.slice(1).map(function (l) { return Math.abs(l.gap); }).filter(function (g, i) { return g < 3 * lines[i + 1].sz; }).sort(function (a, b) { return a - b; }), mid = steps[steps.length >> 1] || 0;
    stat.text = lines.map(function (l, i) { return (i ? (mid && l.gap > 1.3 * mid ? "\n\n" : "\n") : "") + l.t; }).join("");
    return stat;
  };
  function tidy(t) {
    return t.normalize("NFC").replace(/[\uf000-\uf0ff]/g, function (c) { c = c.charCodeAt(0) & 255; return c === 0x6e || c > 126 ? "•" : String.fromCharCode(c); })
      .replace(/[\ufb00-\ufb06]/g, function (c) { return c.normalize("NFKD"); }).replace(/\u00ad/g, "").replace(/[\u00a0\u2000-\u200a\u202f\t]/g, " ").replace(/[\x00-\x08\x0b-\x1f\u200b-\u200d\ue000-\uefff]/g, "")
      .replace(/ {2,}/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  }
  function letters(s) { return s.replace(/\s+/g, "").length; }
  function pdf(b, step) {      // step(trang, tong): bao tien do; nghi giua cac trang de man hinh khong dung
    var p = new Pdf(b), n = p.pages.length, out = [], pics = 0, bad = 0, good = 0, i = 0;
    return new Promise(function (ok, no) {
      (function next() {
        try {
          for (var t = Date.now(); i < n && Date.now() - t < 60; i++) {
            var r; try { r = p.page(i); } catch (e) { r = { text: "", images: 1, bad: 0, good: 0 }; }
            var s = tidy(r.text); bad += r.bad; good += r.good;
            if (letters(s) < 15 && r.images) pics++;
            if (s) out.push(s);
          }
          if (i < n) { if (step) step(i, n); return setTimeout(next, 0); }
          var text = out.join("\n\n"), broken = bad > 0.25 * (bad + good);
          ok({ text: broken || pics > n / 2 ? "" : text, pages: n, scan: broken || pics > n / 2 || (letters(text) < 50 && (pics || !text)) ? n : 0, pics: pics });
        } catch (e) { no(e); }
      })();
    });
  }

  // ---------------------------------------------------------------- cat bai dai (giong chunker.split_body)
  function split(body, max) {
    body = String(body || "").trim();
    if (!body) return [];
    if (max <= 0 || body.length <= max) return [body];
    var raw = [], line = [], fence = "";
    function cut() { if (line.some(function (x) { return x.trim(); })) raw.push(line.join("\n").replace(/^\n+|\n+$/g, "")); line = []; }
    body.split("\n").forEach(function (ln) {
      var m = /^\s*(```|~~~)/.exec(ln);
      if (!fence) { if (m) { cut(); fence = m[1]; line = [ln]; } else if (ln.trim()) line.push(ln); else cut(); }
      else { line.push(ln); if (ln.trim().indexOf(fence) === 0) { cut(); fence = ""; } }
    });
    cut();
    var bl = [], parts = [], cur = [], len = 0;
    raw.forEach(function (b) { var p = bl[bl.length - 1]; if (p && p.indexOf("\n") < 0 && /^#{1,6}\s+\S/.test(p)) bl[bl.length - 1] = p + "\n\n" + b; else bl.push(b); });
    function flush() { if (cur.length) { parts.push(cur.join("\n\n")); cur = []; len = 0; } }
    bl.forEach(function (b) {
      if (b.length > max) { flush(); parts.push.apply(parts, hard(b, max)); return; }
      if (cur.length && len + 2 + b.length > max) flush();
      cur.push(b); len += b.length + (len ? 2 : 0);
    });
    flush();
    parts = parts.map(function (p) { return p.trim(); }).filter(Boolean);
    var n = parts.length;
    if (n > 1 && parts[n - 1].length < MIN_PART && parts[n - 2].length + 2 + parts[n - 1].length <= max) parts.splice(n - 2, 2, parts[n - 2] + "\n\n" + parts[n - 1]);
    return parts;
  }
  function hard(text, max) {
    var out = [], cur = "";
    text.split("\n").forEach(function (u) {
      while (u.length > max) {
        var w = u.slice(0, max), re = /[.!?;:]\s+/g, m, i = 0;
        while ((m = re.exec(w))) i = re.lastIndex;
        if (i <= Math.floor(max / 3)) { var sp = w.lastIndexOf(" "); i = sp > Math.floor(max / 3) ? sp + 1 : max; }
        var head = u.slice(0, i).trimEnd(); u = u.slice(i).trimStart();
        if (!head) break;
        if (cur) { out.push(cur); cur = ""; }
        out.push(head);
      }
      if (!u) return;
      if (cur && cur.length + 1 + u.length > max) { out.push(cur); cur = u; } else cur = cur ? cur + "\n" + u : u;
    });
    if (cur) out.push(cur);
    return out.filter(function (p) { return p.trim(); });
  }

  // ---------------------------------------------------------------- bai viet tren trang web (ban goc: webfetch.html_to_article)
  function set(s) { var o = Object.create(null); s.split(" ").forEach(function (k) { o[k] = 1; }); return o; }
  var VOID = set("area base br col embed hr img input link meta param source track wbr");
  var SKIP = set("script style noscript svg nav header footer aside form button iframe select template canvas video audio object dialog head title");
  var BLOCK = set("p div section article main ul ol li blockquote pre table tr figure figcaption dl dt dd h1 h2 h3 h4 h5 h6 hr br");
  var NOISE = /comment|share|social|related|breadcrumb|banner|advert|\bads?\b|menu|sidebar|newsletter|subscribe|popup|cookie|tag-?list|author-?box|footer|navigation/i;
  var HINT = /article|content|post|entry|detail|story|main|body-?text/i;
  var ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", ndash: "–", mdash: "—", hellip: "…", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", sbquo: "‚", bdquo: "„",
              bull: "•", trade: "™", euro: "€", rarr: "→", larr: "←", le: "≤", ge: "≥", ne: "≠", zwnj: "\u200c", zwj: "\u200d", ensp: "\u2002", emsp: "\u2003", thinsp: "\u2009" };
  ("nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest " +
   "Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig " +
   "agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml")
    .split(" ").forEach(function (n, i) { ENT[n] = String.fromCharCode(160 + i); });
  function ent(s) {
    return s.indexOf("&") < 0 ? s : s.replace(/&(#[xX][0-9a-fA-F]+|#\d+|\w+);/g, function (m, e) {
      if (e.charAt(0) !== "#") return Object.prototype.hasOwnProperty.call(ENT, e) ? ENT[e] : m;
      var c = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : "";
    });
  }
  function article(html) {      // -> { title, text, author, published }
    var meta = Object.create(null), title = "", inTitle = false, top = { tag: "root", a: {}, c: [] }, stack = [top];
    var re = /<!--[\s\S]*?(?:-->|$)|<[!?][^>]*>|<(\/?)([a-zA-Z][^\s\/>]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g, m, at = 0, i;
    function text(s) { if (!s) return; s = ent(s); if (inTitle) title += s; stack[stack.length - 1].c.push(s); }
    function close(tag) {
      if (tag === "title") inTitle = false;
      for (var k = stack.length - 1; k > 0; k--) if (stack[k].tag === tag) { stack.length = k; return; }
    }
    while ((m = re.exec(html))) {
      text(html.slice(at, m.index)); at = re.lastIndex;
      if (!m[2]) continue;
      var tag = m[2].toLowerCase(), a = Object.create(null), ar = /([^\s=\/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+)))?/g, x;
      if (m[1]) { close(tag); continue; }
      while ((x = ar.exec(m[3]))) a[x[1].toLowerCase()] = ent(x[2] !== undefined ? x[2] : x[3] !== undefined ? x[3] : x[4] || "");
      if (tag === "meta") { var key = (a.property || a.name || "").toLowerCase(); if (key && a.content && !(key in meta)) meta[key] = a.content.trim(); continue; }
      if (tag === "title") inTitle = true;
      if ((tag === "p" || tag === "li") && stack[stack.length - 1].tag === tag) stack.pop();
      var n = { tag: tag, a: a, c: [] };
      stack[stack.length - 1].c.push(n);
      if (tag === "script" || tag === "style") {      // khong phai chu cua bai: bo qua toi the dong
        var end = new RegExp("<\\/" + tag + "\\s*>", "gi"); end.lastIndex = at;
        at = re.lastIndex = end.exec(html) ? end.lastIndex : html.length;
        continue;
      }
      if (!VOID[tag]) { stack.push(n); if (/\/\s*$/.test(m[3])) close(tag); }
    }
    text(html.slice(at));
    function noisy(n) {
      if (SKIP[n.tag] || "hidden" in n.a || n.a["aria-hidden"] === "true" || /^(navigation|banner|complementary)$/.test(n.a.role || "")) return true;
      if (/^(html|body|main|article)$/.test(n.tag)) return false;
      var id = (n.a.id || "") + " " + (n.a["class"] || "");
      return !!id.trim() && NOISE.test(id) && !HINT.test(n.a.id || "");
    }
    function size(n) { return n.n === undefined ? (n.n = n.c.reduce(function (s, c) { return s + (typeof c === "string" ? c.trim().length : size(c)); }, 0)) : n.n; }
    var nodes = [];
    (function walk(n) { nodes.push(n); n.c.forEach(function (c) { if (typeof c !== "string") walk(c); }); })(top);
    nodes = nodes.filter(function (n) { return !noisy(n); });
    function best(ok) { var b = null; nodes.forEach(function (n) { if (ok(n) && (!b || size(n) > size(b))) b = n; }); return b && size(b) > 200 ? b : null; }
    var root_ = best(function (n) { return n.tag === "article"; }) || best(function (n) { return n.tag === "main"; }) ||
      best(function (n) { return n.a.role === "main" || HINT.test((n.a.id || "") + " " + (n.a["class"] || "")); }) || nodes.filter(function (n) { return n.tag === "body"; })[0] || top;
    function inline(n) { return n.c.map(function (c) { return typeof c === "string" ? c : noisy(c) || c.tag === "img" ? "" : c.tag === "br" ? "\n" : inline(c); }).join(""); }
    function one(s) { return s.replace(/\s+/g, " ").trim(); }
    function render(n, out, depth) {
      var buf = "";
      function flush() {
        var t = buf.replace(/[ \t\r\f\v]+/g, " ").split("\n").map(function (s) { return s.trim(); }).join("\n").trim();
        if (t) out.push(t);
        buf = "";
      }
      n.c.forEach(function (c) {
        if (typeof c === "string") { buf += c; return; }
        if (noisy(c)) return;
        if (!BLOCK[c.tag]) { buf += inline(c); return; }
        if (c.tag === "br") { buf += "\n"; return; }
        flush();
        var t, sub = [], rows = [];
        if (/^h[1-6]$/.test(c.tag)) { t = one(inline(c)); if (t) out.push("######".slice(0, Math.min(+c.tag.charAt(1) + 1, 6)) + " " + t); }
        else if (c.tag === "ul" || c.tag === "ol") c.c.forEach(function (li) {
          if (typeof li === "string" || li.tag !== "li" || noisy(li)) return;
          var s = []; render(li, s, depth + 1);
          if (s.length) { out.push(new Array(depth + 1).join("  ") + "- " + s[0].replace(/\n/g, " ")); out.push.apply(out, s.slice(1)); }
        });
        else if (c.tag === "table") {
          (function rowsOf(x) {
            if (x.tag === "tr") {
              var cells = x.c.filter(function (d) { return d.tag === "td" || d.tag === "th"; }).map(function (d) { return one(inline(d)).replace(/\|/g, "/"); });
              if (cells.some(Boolean)) rows.push("| " + cells.join(" | ") + " |");
            }
            x.c.forEach(function (y) { if (typeof y !== "string") rowsOf(y); });
          })(c);
          if (rows.length > 1) rows.splice(1, 0, "|" + new Array(rows[0].split("|").length - 1).join(" --- |"));
          if (rows.length) out.push(rows.join("\n"));
        } else if (c.tag === "blockquote") { render(c, sub, depth); if (sub.length) out.push(sub.join("\n\n").split("\n").map(function (l) { return "> " + l; }).join("\n")); }
        else if (c.tag === "pre") { t = inline(c).replace(/^\n+|\n+$/g, ""); if (t.trim()) out.push("```\n" + t + "\n```"); }
        else if (c.tag !== "hr") render(c, out, depth);
      });
      flush();
    }
    var parts = [];
    render(root_, parts, 0);
    title = one(meta["og:title"] || title);
    if (parts.length && title && parts[0].replace(/^[# ]+/, "").trim() === title) parts.shift();
    return { title: title, text: parts.join("\n\n").replace(/\n{3,}/g, "\n\n").trim(), author: meta.author || meta["article:author"] || "", published: meta["article:published_time"] || meta.date || "" };
  }

  // read(byte, ten file, tien do) -> { text, pages, scan }; loi: e.code
  function read(b, name, step) {
    var ext = (/\.(\w+)$/.exec(String(name || "").toLowerCase()) || [])[1];
    try {
      if (ext === "pdf") return pdf(b, step);
      var f = { docx: docx, xlsx: xlsx, csv: csv, doc: doc }[ext];
      if (!f) return Promise.reject(fail("unsupported"));
      return Promise.resolve({ text: f(b), pages: 0, scan: 0 });
    } catch (e) { return Promise.reject(e.code ? e : fail(ext + "_unreadable")); }
  }
  root.DocFile = { read: read, split: split, inflate: inflate, article: article };
})(typeof self !== "undefined" ? self : globalThis);
