// VanBiz service worker — เปิดแอปเร็ว และยังเปิดดูได้ตอนเน็ตหลุด (ลิฟต์ / ชั้นใต้ดิน)
// - หน้าเว็บ: ลองโหลดจากเน็ตก่อน ถ้าเน็ตหลุดหรือช้าเกิน 3 วินาที ใช้ฉบับที่เก็บไว้ในเครื่อง
// - สไตล์ / สคริปต์ / ไอคอน / ฟอนต์: ใช้ที่เก็บไว้ทันที แล้วอัปเดตเบื้องหลัง
// - รูปย่อจาก Google Drive: โหลดจากเน็ตตามปกติ ถ้าเน็ตหลุดใช้รูปที่เคยเปิดแล้ว
// - ข้อมูลจาก Apps Script (POST) ไม่ผ่านที่นี่ — แอปเก็บข้อมูลล่าสุดไว้เองใน localStorage
var CORE = 'vanbiz-core-v1';
var IMAGES = 'vanbiz-images-v1';
var MAX_IMAGES = 300;
var PAGE_TIMEOUT_MS = 3000;
var APP_PAGE = new URL('./', self.location.href).pathname;   // /VanBiz/

// เฉพาะหน้าแอป (/VanBiz/ หรือ /VanBiz/index.html) — เปิดไฟล์อื่นในเว็บ (เช่น manifest.json) ต้องไม่ไปทับหน้าแอปที่เก็บไว้
function isAppPage(url) { return url.pathname === APP_PAGE || url.pathname === APP_PAGE + 'index.html'; }

self.addEventListener('install', function(e) {
  e.waitUntil(caches.open(CORE)
    .then(function(cache) { return cache.addAll(['./', 'manifest.json', 'apple-touch-icon.png', 'icon-192.png']); })
    .catch(function() {})  // ไม่มีเน็ตตอนติดตั้ง: หน้าเว็บจะส่งรายการไฟล์มาให้เก็บทีหลัง
    .then(function() { return self.skipWaiting(); }));
});

self.addEventListener('activate', function(e) {
  e.waitUntil(caches.keys().then(function(keys) {
    return Promise.all(keys.filter(function(k) { return /^vanbiz-/.test(k) && k !== CORE && k !== IMAGES; })
      .map(function(k) { return caches.delete(k); }));
  }).then(function() { return self.clients.claim(); }));
});

self.addEventListener('fetch', function(e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin === self.location.origin) {
    if (req.mode !== 'navigate') e.respondWith(savedFirst(e));
    else if (isAppPage(url)) e.respondWith(pageFirst(e));
  } else if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(savedFirst(e));
  } else if (url.hostname === 'lh3.googleusercontent.com' && /=w\d+/.test(url.pathname)) {
    e.respondWith(imageFromNetwork(e));
  }
});

// ครั้งแรกที่เปิด ไฟล์ของหน้าโหลดก่อน service worker พร้อม — หน้าเว็บส่งรายการมาให้เก็บไว้ใช้ตอนออฟไลน์
self.addEventListener('message', function(e) {
  var d = e.data || {};
  if (d.type !== 'cache' || !Array.isArray(d.urls)) return;
  e.waitUntil(caches.open(CORE).then(function(cache) {
    return Promise.all(d.urls.map(function(u) {
      var url;
      try { url = new URL(u, self.location.href); } catch (err) { return null; }
      if (url.origin !== self.location.origin) return null;
      var key = isAppPage(url) ? './' : url.href;
      return cache.match(key).then(function(hit) {
        if (hit) return null;
        return fetch(url.href).then(function(res) { return res.ok ? cache.put(key, res) : null; });
      }).catch(function() {});
    }));
  }));
});

function pageFirst(e) {
  var net = fetch(e.request);
  e.waitUntil(net.then(function(res) {
    if (!res.ok) return null;
    var copy = res.clone();
    return caches.open(CORE).then(function(cache) { return cache.put('./', copy); });
  }).catch(function() {}));
  var saved = function() { return caches.open(CORE).then(function(cache) { return cache.match('./'); }); };
  return new Promise(function(resolve) {
    var done = false;
    var useSaved = function(res) {
      if (done) return;
      done = true;
      resolve(saved().then(function(hit) { return hit || res || net; }));
    };
    var timer = setTimeout(function() { useSaved(); }, PAGE_TIMEOUT_MS);
    net.then(function(res) {
      clearTimeout(timer);
      if (res.ok || res.type === 'opaqueredirect') { if (!done) { done = true; resolve(res); } }
      else useSaved(res);
    }, function() { clearTimeout(timer); useSaved(); });
  });
}

function savedFirst(e) {
  var req = e.request;
  return caches.open(CORE).then(function(cache) {
    return cache.match(req, { ignoreVary: true }).then(function(hit) {
      var net = fetch(req).then(function(res) {
        if (!res.ok && res.type !== 'opaque') return res;
        var copy = res.clone();
        return cache.put(req, copy).then(function() { return res; }, function() { return res; });
      });
      if (hit) { e.waitUntil(net.catch(function() {})); return hit; }
      return net;
    });
  });
}

// ขอรูปแบบ CORS เพื่อรู้ว่ารูปโหลดสำเร็จจริงก่อนเก็บ (ไม่เก็บหน้า error) — ถ้า Google ไม่อนุญาต CORS ใช้วิธีเดิมและไม่เก็บรูป
var corsBlocked = false;
function imageFromNetwork(e) {
  var req = e.request;
  var saved = function() { return caches.open(IMAGES).then(function(cache) { return cache.match(req.url); }); };
  var plain = function() { return fetch(req); };
  if (corsBlocked) return plain().catch(function() { return saved().then(function(hit) { return hit || Promise.reject(new TypeError('offline')); }); });
  return fetch(req.url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' }).then(function(res) {
    if (res.ok) {
      var copy = res.clone();
      e.waitUntil(caches.open(IMAGES).then(function(cache) {
        return cache.put(req.url, copy).then(function() { return trim(cache, MAX_IMAGES); });
      }).catch(function() {}));
    }
    return res;
  }, function() {
    return saved().then(function(hit) {
      return hit || plain().then(function(res) { corsBlocked = true; return res; });
    });
  });
}

function trim(cache, max) {
  return cache.keys().then(function(keys) {
    return Promise.all(keys.slice(0, Math.max(0, keys.length - max)).map(function(k) { return cache.delete(k); }));
  });
}
