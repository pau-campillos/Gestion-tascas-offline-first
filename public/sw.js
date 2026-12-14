importScripts('/db.js');

const SHELL_CACHE = 'manteniment-shell-v1';
const DATA_CACHE = 'manteniment-data-v1';

const APP_SHELL = [
  '/',
  '/index.html',
  '/style.css',
  '/db.js',
  '/app.js',
  '/manifest.json',
  '/icon.svg'
];

// 1. INSTAL·LACIÓ: precàrrega de l'App Shell
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(APP_SHELL))
  );
  self.skipWaiting();
});

// 2. ACTIVACIÓ: neteja de memòries cau antigues
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((claus) =>
      Promise.all(
        claus
          .filter((clau) => clau !== SHELL_CACHE && clau !== DATA_CACHE)
          .map((clau) => caches.delete(clau))
      )
    )
  );
  self.clients.claim();
});

// 3. INTERCEPCIÓ DE XARXA (fetch): estratègies de memòria cau
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Només gestionem peticions GET del nostre propi origen (POST/PUT -> Network Only)
  if (request.method !== 'GET' || url.origin !== self.location.origin) {
    return;
  }

  // API REST (GET): estratègia Network First amb fallback a Cache API
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(request)
        .then((resposta) => {
          if (resposta.ok) {
            const copia = resposta.clone();
            caches.open(DATA_CACHE).then((cache) => cache.put(request, copia));
          }
          return resposta;
        })
        .catch(() =>
          caches.match(request).then(
            (enCatxe) =>
              enCatxe ||
              new Response(JSON.stringify({ offline: true }), {
                status: 503,
                headers: { 'Content-Type': 'application/json' }
              })
          )
        )
    );
    return;
  }

  // Recursos estàtics (App Shell): estratègia Cache First
  event.respondWith(
    caches.match(request).then((enCatxe) => enCatxe || fetch(request))
  );
});

// 4. SINCRONITZACIÓ DIFERIDA (Background Sync)
self.addEventListener('sync', (event) => {
  if (event.tag === 'sync-comunicats') {
    event.waitUntil(
      self.DB.sincronitzarCua().then(async (resultat) => {
        // Avisem totes les pestanyes obertes perquè refresquin la vista
        const clients = await self.clients.matchAll({ type: 'window' });
        for (const client of clients) {
          client.postMessage({ type: 'SYNC_COMPLETE', resultat });
        }
      })
    );
  }
});