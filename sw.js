// OPS eBrain – service worker: mo app duoc khi mat song (giao dien luu san). Ghi chu cho gui nam trong localStorage.
// Co mang: LUON hoi lai GitHub (cache: "no-cache") -> ban sua moi co ngay, khong doi bo nho dem 10 phut cua Pages.
const CACHE = "ebrain-v28", GOC = "ebrain-goc", CFG = "ebrain-cfg";      // CFG: dia chi + khoa cua may nay, de hoi noi dung nhac khi app dang dong
const SHELL = ["./", "index.html", "docfile.js", "manifest.webmanifest", "icon-192.png", "icon-512.png", "apple-touch-icon.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== CFG && k !== GOC).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;   // Google / phong chu: de trinh duyet tu lo
  const key = e.request.mode === "navigate" ? "index.html" : e.request;
  e.respondWith(
    fetch(url.href, { cache: "no-cache" }).then((r) => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(key, copy)); }
      return r;
    }).catch(() => caches.match(key).then((m) => m || caches.match("index.html")))
  );
});

// J84: Google gui 1 tieng goi rong (khong co chu nao di qua ben thu ba) -> app tu hoi kho cua ban xem nhac gi roi hien thong bao.
async function google(action, more) {
  const hit = await (await caches.open(CFG)).match("cfg");
  if (!hit) return null;
  const cfg = await hit.json(), stop = new AbortController(), t = setTimeout(() => stop.abort(), 20000);
  try {
    const r = await fetch(cfg.u, { method: "POST", body: JSON.stringify(Object.assign({ phone: cfg.d, action: action }, more)), redirect: "follow", cache: "no-store", signal: stop.signal });
    const d = await r.json();
    return d.ok ? d : null;
  } finally { clearTimeout(t); }
}
const whatToSay = () => google("push_due").then((d) => (d && d.lines.length ? d : null));
self.addEventListener("push", (e) => {
  e.waitUntil(whatToSay().catch(() => null).then((d) =>
    self.registration.showNotification("eBrain nhắc bạn", { body: d ? d.lines.join("\n") : "Có việc cần nhắc. Bấm để mở eBrain.", tag: "ebrain-" + (d ? d.at : "x"), icon: "icon-192.png", lang: "vi",
      data: { i: d && d.i || "" }, actions: d && d.i ? [{ action: "done", title: "Xong" }, { action: "later", title: "Để mai" }] : [] })));      // J86: bam ngay tren thong bao (iPhone khong hien nut nay)
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const i = e.notification.data && e.notification.data.i;
  if (i && e.action) {
    e.waitUntil(google("phone_remind_" + e.action, { i: i }).catch(() => null).then((d) => d
      ? self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((l) => l.forEach((c) => c.postMessage("reminds")))
      : self.registration.showNotification("Chưa ghi được", { body: "Có thể do mất mạng. Mở eBrain rồi bấm lại.", tag: "ebrain-loi", icon: "icon-192.png", lang: "vi" })));
    return;
  }
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((l) => (l.length ? l[0].focus() : self.clients.openWindow("./"))));
});
