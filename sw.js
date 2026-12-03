'use strict';
/* LC Projetos e Gestão — service worker: funciona sem internet e recebe os avisos (Web Push, cifrados de ponta a ponta). */
const VERSAO = 'lc-v4';
const ARQUIVOS = ['./', 'index.html', 'estilo.css', 'app.js', 'manifest.webmanifest', 'fontes/fraunces-latin.woff2',
  'icones/icone-192.png', 'icones/icone-512.png', 'icones/icone-maskable-512.png', 'icones/apple-touch-icon.png', 'icones/selo-96.png'];

self.addEventListener('install', e => { e.waitUntil(caches.open(VERSAO).then(c => c.addAll(ARQUIVOS)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSAO).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  // Rede primeiro (sempre a versão mais nova); sem internet, usa a cópia guardada.
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { const c = r.clone(); caches.open(VERSAO).then(k => k.put(e.request, c)); return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true })));
});

function abrirBanco() {
  return new Promise((ok, erro) => {
    const r = indexedDB.open('lc-avisos', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('avisos', { keyPath: 'id', autoIncrement: true });
    r.onsuccess = () => ok(r.result); r.onerror = () => erro(r.error);
  });
}
async function guardarAviso(a) {
  const db = await abrirBanco();
  await new Promise(ok => { const t = db.transaction('avisos', 'readwrite'); t.objectStore('avisos').add(a); t.oncomplete = ok; t.onerror = ok; });
}

self.addEventListener('push', e => {
  let a;
  try { a = e.data.json(); } catch { a = { titulo: 'LC Projetos', corpo: e.data ? e.data.text() : '' }; }
  a.em = a.em || new Date().toISOString();
  e.waitUntil((async () => {
    await guardarAviso(a);
    await self.registration.showNotification(a.titulo || 'LC Projetos', {
      body: a.corpo || '', icon: 'icones/icone-192.png', badge: 'icones/selo-96.png', tag: a.app || 'lc', renotify: true, data: { url: './' },
    });
    for (const c of await self.clients.matchAll({ type: 'window' })) c.postMessage('novo-aviso');
  })());
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    for (const c of cs) if ('focus' in c) return c.focus();
    return self.clients.openWindow('./');
  }));
});
