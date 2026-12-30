// Не кэшируем данные, результаты входа или код старой версии.
self.addEventListener('install', e=>{self.skipWaiting()});
self.addEventListener('activate', e=>{e.waitUntil((async()=>{
  for(const key of await caches.keys()) if(key.startsWith('lifebalance-static-')) await caches.delete(key);
  await self.clients.claim();
})())});
// Firebase SDK и сайт требуют интернет. Оставляем браузерную сетевую обработку без перехвата.
