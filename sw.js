const CACHE_NAME = "atelier-confeitaria-v2";
const ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./manifest.json",
  "./js/config.js",
  "./js/calc-etapa1.js",
  "./js/calc-etapa2.js",
  "./js/calc-etapa3.js",
  "./js/calc-etapa4.js",
  "./js/calc-etapa5.js",
  "./js/calc-calendario.js",
  "./js/ors-route.js",
  "./js/notificacoes.js",
  "./js/etapa2.js",
  "./js/etapa3.js",
  "./js/etapa4.js",
  "./js/etapa5.js",
  "./js/calendario.js",
  "./js/app.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request))
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { aba = "ingredientes", filtro = "todos" } = event.notification.data || {};
  const destino = `./index.html?aba=${encodeURIComponent(aba)}&filtro=${encodeURIComponent(filtro)}`;

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientes) => {
      for (const cliente of clientes) {
        if ("focus" in cliente) {
          cliente.postMessage({ tipo: "NAVEGAR_NOTIFICACAO", aba, filtro });
          return cliente.focus();
        }
      }
      return self.clients.openWindow(destino);
    })
  );
});
