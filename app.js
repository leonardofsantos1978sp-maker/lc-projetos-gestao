'use strict';
/* App antigo desativado: remove o service worker e os dados guardados neste aparelho e leva ao LC PLUS. */
(async () => {
  try { for (const r of await navigator.serviceWorker.getRegistrations()) { const s = await r.pushManager.getSubscription(); if (s) await s.unsubscribe(); await r.unregister(); } } catch { }
  try { for (const k of await caches.keys()) await caches.delete(k); } catch { }
  try { indexedDB.deleteDatabase('lc-avisos'); localStorage.clear(); } catch { }
  setTimeout(() => location.replace('https://central.lcgestaotecnologia.com.br/'), 1500);
})();
