const CACHE = "synapse-v132";
const ARQUIVOS = [".","index.html","style.css","app.js","config.js","manifest.webmanifest","icon.svg","assets/fonts.css"];

/* v132 PONTE+LUPA: conjunto atômico por versão.
   Antes: navegação rede-primeiro gravava index novo no cache velho
   (inclusive 404/500, sem checar resp.ok) e arquivo cache-primeiro
   revalidava gravando app.js novo no cache velho — nascia mistura
   index novo + JS velho. Agora: o conjunto só entra inteiro pelo
   precache da própria versão (addAll falha inteiro se um arquivo
   faltar, sem meio-conjunto); em uso, serve só do cache da versão
   ativa; rede é reserva offline e só cacheia resposta ok.
   Troca de versão continua pelo fluxo da página (SKIP_WAITING). */
self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARQUIVOS)));
});

self.addEventListener("message", e => {
  if (e.data && e.data.tipo === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(chaves => Promise.all(chaves.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;

  e.respondWith(
    caches.open(CACHE).then(cache =>
      cache.match(e.request.mode === "navigate" ? "index.html" : e.request,
        { ignoreSearch: true }).then(cacheado => {
        if (cacheado) return cacheado;
        return fetch(e.request).then(resp => {
          if (resp.ok) {
            const copia = resp.clone();
            cache.put(e.request.mode === "navigate" ? "index.html" : e.request, copia);
          }
          return resp;
        });
      })
    )
  );
});
