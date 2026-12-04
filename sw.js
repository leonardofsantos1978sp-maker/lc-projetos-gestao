'use strict';
/* App antigo desativado: este service worker se remove e limpa o que guardou. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) await caches.delete(k);
  await self.registration.unregister();
  for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate('https://central.lcgestaotecnologia.com.br/');
})()));
