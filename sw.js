const CACHE = "synapse-v92";
const ARQUIVOS = [".","index.html","style.css","app.js","config.js","manifest.webmanifest","icon.svg","assets/fonts.css","assets/logos.js"];

self.addEventListener("install", e => {
  /* baixa a versão nova sem trocar no meio do uso:
     quem manda ativar é a página, depois de avisar (SKIP_WAITING) */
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

  /* navegação: rede primeiro (pega versão nova), cache se estiver offline */
  if (e.request.mode === "navigate") {
    e.respondWith(
      fetch(e.request)
        .then(resp => {
          const copia = resp.clone();
          caches.open(CACHE).then(c => c.put("index.html", copia));
          return resp;
        })
        .catch(() => caches.match("index.html", { ignoreSearch: true }))
    );
    return;
  }

  /* arquivos: cache primeiro, atualiza em segundo plano */
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then(cacheado => {
      const rede = fetch(e.request).then(resp => {
        if (resp.ok) {
          const copia = resp.clone();
          caches.open(CACHE).then(c => c.put(e.request, copia));
        }
        return resp;
      }).catch(() => cacheado);
      return cacheado || rede;
    })
  );
});
