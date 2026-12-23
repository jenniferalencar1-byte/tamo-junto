// Sempre busca a versão nova; sem internet, abre a última tela salva.
const CAIXA = "tmj-1";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.startsWith("/api")) return;
  const chave = u.pathname;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); e.waitUntil(caches.open(CAIXA).then(x => x.put(chave, c))); } return r; })
    .catch(async () => (await caches.match(chave)) || Response.error()));
});
