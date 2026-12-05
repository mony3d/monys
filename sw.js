/* খাবার ও স্বাস্থ্য: অফলাইনে খোলার জন্য সার্ভিস ওয়ার্কার।
   অ্যাপের নিজের ফাইলগুলো ফোনে জমা রাখে, তবে ইন্টারনেট থাকলে সবসময় নতুনটা আনে; লগইন আর ডাটাবেসের অনুরোধ (Google, Firebase) সবসময় ইন্টারনেট দিয়ে যায়।
   নতুন সংস্করণ তুললে নিচের VERSION বদলান। */
const VERSION = 'khabar-r59-25d4922c';
const PACK = 'langpack.js?v=f0ed24ea'; // the Italian language pack: not in SHELL (Bengali users never need it); kept offline only for people who already used it
const SHELL = ['./', 'index.html', 'account.js', 'firebase-config.js', 'privacy.html', 'manifest.webmanifest',
  'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)
    .then(() => caches.match('langpack.js', { ignoreSearch: true }))
    .then(had => had ? c.add(PACK).catch(() => {}) : null))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Firebase, Google, fonts: straight to the network
  if (req.mode === 'navigate') {
    // pages: try the network first so updates arrive, fall back to the saved copy when offline
    e.respondWith(fetch(req).then(r => { const cp = r.clone(); caches.open(VERSION).then(c => c.put(req, cp)); return r; })
      .catch(() => caches.match(req).then(r => r || caches.match('index.html'))));
    return;
  }
  // files: network first, so a new upload shows at once; the saved copy only when offline
  e.respondWith(fetch(req, { cache: 'no-cache' }).then(r => { if (r.ok) { const cp = r.clone(); caches.open(VERSION).then(c => c.put(req, cp)); } return r; })
    .catch(() => caches.match(req)));
});
