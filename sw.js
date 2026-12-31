const CACHE = "synapse-v139";
const CACHE_FONTES = "synapse-fontes-v1";
const ARQUIVOS = [".","index.html","style.css","app.js","config.js","manifest.webmanifest","icon.svg","icons/icon-192.png","icons/icon-512.png"];

/* v133 PONTE+LUPA: conjunto atômico por versão (v132) + fonte fora do
   precache por versão. Antes fonts.css (257 KB) rebaixava a cada
   versão; agora mora em cache próprio de nome estável e só entra
   uma vez (resposta ok). Se um dia a fonte mudar, sobe o nome
   CACHE_FONTES junto. Em uso serve só do cache da versão ativa;
   rede é reserva e só cacheia resposta ok (404/500 nunca vira o
   index offline). Troca de versão pelo fluxo da página. */
self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARQUIVOS)));
});

self.addEventListener("message", e => {
  if (e.data && e.data.tipo === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(chaves => Promise.all(chaves
        .filter(k => k !== CACHE && k !== CACHE_FONTES)
        .map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  const ehFonte = url.pathname.endsWith("/assets/fonts.css") ||
    url.pathname.endsWith("assets/fonts.css");

  e.respondWith(
    caches.open(ehFonte ? CACHE_FONTES : CACHE).then(cache =>
      cache.match(e.request.mode === "navigate" ? "index.html" : e.request,
        { ignoreSearch: true }).then(cacheado => {
        if (cacheado) return cacheado;
        return fetch(e.request).then(resp => {
          if (resp.ok) {
            const copia = resp.clone();
            cache.put(e.request.mode === "navigate" ? "index.html" : e.request, copia);
          }
          return resp;
        }).catch(erro => {
          /* offline sem cache da rota: navegação cai no index guardado */
          if (e.request.mode === "navigate")
            return cache.match("index.html", { ignoreSearch: true })
              .then(idx => idx || Promise.reject(erro));
          throw erro;
        });
      })
    )
  );
});
