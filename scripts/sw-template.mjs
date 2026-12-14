// Text service workera (10.2). Čistá funkcia: rovnaký vstup dá rovnaký text.
// Vygenerovaný kód nepoužíva import ani nič mimo globálnych self, caches a fetch.
// Nikdy nesiaha na IndexedDB ani localStorage a maže iba vlastné staré cache.
export function renderServiceWorker(files, buildId) {
  return `const CACHE_PREFIX = 'fm-cache-';
const CACHE = CACHE_PREFIX + ${JSON.stringify(buildId)};
const FILES = ${JSON.stringify(files)};

// cache: 'reload' obíde HTTP cache, aby sa neuložila stará kópia.
async function precache() {
  const cache = await caches.open(CACHE);
  await Promise.all(FILES.concat('./').map(async (url) => {
    const response = await fetch(url, { cache: 'reload' });
    if (!response.ok) throw new Error('Nepodarilo sa stiahnuť ' + url);
    await cache.put(url, response);
  }));
}

async function removeOldCaches() {
  const keys = await caches.keys();
  await Promise.all(keys
    .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE)
    .map((key) => caches.delete(key)));
}

function isSameOrigin(url) {
  return url.startsWith(self.location.origin + '/');
}

// Navigácia dostane index.html; cache sa za behu nedopĺňa.
async function respond(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request.mode === 'navigate' ? 'index.html' : request);
  return cached ?? fetch(request);
}

// Nová verzia čaká, kým ju appka nepustí správou SKIP_WAITING.
self.addEventListener('install', (event) => {
  event.waitUntil(precache());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(removeOldCaches().then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || !isSameOrigin(request.url)) return;
  event.respondWith(respond(request));
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});
`;
}
