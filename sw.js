/* ============================================================================
   SI-SUPERVISI — Service Worker (PWA)
   • Aset statis: cache-dulu + segarkan di latar (aplikasi terbuka instan, juga offline)
   • Navigasi (index.html) & js/config.js: jaringan-dulu, cadangan cache saat offline
   • Permintaan ke Google Apps Script / Drive / domain lain TIDAK PERNAH di-cache
   • Rilis baru: naikkan VERSI → halaman menawarkan tombol "Perbarui"
   ============================================================================ */
const VERSI = 'si-supervisi-v2.0.0';
const ASET = [
  './', './index.html', './manifest.json',
  './css/style.css?v=2.0.0', './css/ikon.css?v=2.0.0', './css/font.css?v=2.0.0',
  './js/config.js?v=2.0.0', './js/app.js?v=2.0.0',
  './vendor/bootstrap.min.css?v=2.0.0', './vendor/bootstrap.bundle.min.js?v=2.0.0', './vendor/chart.umd.js?v=2.0.0',
  './fonts/inter-latin-400-normal.woff2', './fonts/inter-latin-500-normal.woff2', './fonts/inter-latin-600-normal.woff2',
  './fonts/inter-latin-700-normal.woff2', './fonts/poppins-latin-500-normal.woff2', './fonts/poppins-latin-600-normal.woff2',
  './fonts/poppins-latin-700-normal.woff2',
  './icons/icon-192.png', './icons/icon-512.png', './icons/favicon-32.png', './icons/apple-touch-icon.png'
];

self.addEventListener('install', e => {
  // cache: 'reload' → lewati cache HTTP GitHub Pages agar berkas rilis baru benar-benar terambil
  e.waitUntil(caches.open(VERSI).then(c => c.addAll(ASET.map(u => new Request(u, { cache: 'reload' })))));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSI).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('message', e => {
  if (e.data && e.data.tipe === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;                          // POST ke API: langsung ke jaringan
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;           // script.google.com, Drive, dll.: tidak disentuh

  // Halaman: jaringan-dulu (rilis baru cepat terlihat), cadangan cache saat offline
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then(r => { const k = r.clone(); caches.open(VERSI).then(c => c.put('./index.html', k)); return r; })
      .catch(() => caches.match('./index.html').then(r => r || caches.match('./'))));
    return;
  }
  // config.js: jaringan-dulu (URL backend bisa diganti tanpa menunggu rilis)
  if (url.pathname.endsWith('/js/config.js')) {
    e.respondWith(fetch(req).then(r => { const k = r.clone(); caches.open(VERSI).then(c => c.put(req, k)); return r; }).catch(() => caches.match(req, { ignoreSearch: true })));
    return;
  }
  // Aset statis: cache-dulu + segarkan di latar (stale-while-revalidate)
  e.respondWith(caches.open(VERSI).then(c => c.match(req).then(hit => {
    const jaringan = fetch(req).then(r => { if (r && r.ok) c.put(req, r.clone()); return r; }).catch(() => hit);
    return hit || jaringan;
  })));
});
