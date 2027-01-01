const CACHE = "synapse-v162";
/* v2: fonts.css ganhou Manrope 400/600 reais (segunda passada
   v157); sem subir o nome, o cache estável serviria a fonte
   antiga para sempre. Contagem do pré-carregamento não muda:
   continua um arquivo só (39 no total). */
const CACHE_FONTES = "synapse-fontes-v2";
const ARQUIVOS = [".","index.html","style.css","app.js","config.js","manifest.webmanifest","icon.svg","icons/icon-192.png","icons/icon-512.png","icons/icon-1024.png","icons/apple-touch-icon.png","icons/favicon-32.png"];
/* v156 pré-carregamento (ordem 01/01/2027): fonte e logos de banco
   entram no install, não na hora de usar. Fonte mora no cache
   estável; logos são best-effort (um 404 não derruba o install). */
const LOGOS = [
  "assets/logos/avenue.webp",
  "assets/logos/bb.webp",
  "assets/logos/bradesco.webp",
  "assets/logos/btg.webp",
  "assets/logos/c6.webp",
  "assets/logos/caixa.webp",
  "assets/logos/clear.webp",
  "assets/logos/genial.webp",
  "assets/logos/inter.webp",
  "assets/logos/interempresas.webp",
  "assets/logos/ion.webp",
  "assets/logos/itau.webp",
  "assets/logos/mercadopago.webp",
  "assets/logos/modal.webp",
  "assets/logos/neon.webp",
  "assets/logos/next.webp",
  "assets/logos/nomad.webp",
  "assets/logos/nubank.webp",
  "assets/logos/pagbank.webp",
  "assets/logos/picpay.webp",
  "assets/logos/rico.webp",
  "assets/logos/santander.webp",
  "assets/logos/sofisa.webp",
  "assets/logos/toro.webp",
  "assets/logos/wise.webp",
  "assets/logos/xp.webp"
];

/* v133 PONTE+LUPA: conjunto atômico por versão (v132) + fonte fora do
   precache por versão. Antes fonts.css (257 KB) rebaixava a cada
   versão; agora mora em cache próprio de nome estável e só entra
   uma vez (resposta ok). Se um dia a fonte mudar, sobe o nome
   CACHE_FONTES junto. Em uso serve só do cache da versão ativa;
   rede é reserva e só cacheia resposta ok (404/500 nunca vira o
   index offline). Troca de versão pelo fluxo da página. */
self.addEventListener("install", e => {
  e.waitUntil(Promise.all([
    caches.open(CACHE).then(c => c.addAll(ARQUIVOS)),
    caches.open(CACHE_FONTES).then(c =>
      c.match("assets/fonts.css").then(tem =>
        tem ? null : c.add("assets/fonts.css"))).catch(() => {}),
    caches.open(CACHE).then(c =>
      Promise.allSettled(LOGOS.map(l => c.add(l))))
  ]));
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
