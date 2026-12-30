const CACHE='lifebalance-static-v1';
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(CACHE).then(c=>c.addAll(['./style.css','./app.js','./manifest.webmanifest','./icon-192.png','./icon-512.png'])))});
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==self.location.origin||!['style.css','app.js','manifest.webmanifest','icon-192.png','icon-512.png'].includes(u.pathname.split('/').pop()))return;e.respondWith(fetch(e.request).catch(()=>caches.match(e.request)))});
