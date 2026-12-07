const CACHE = 'transitpulse-shell-v1';
self.addEventListener('install', (event: any) => { event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(['/','/manifest.webmanifest']))); self.skipWaiting(); });
self.addEventListener('activate', (event: any) => { event.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', (event: any) => { const request = event.request; if (request.method !== 'GET' || new URL(request.url).pathname.startsWith('/api/')) return; event.respondWith(fetch(request).catch(() => caches.match(request))); });
