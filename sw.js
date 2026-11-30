/* Llevu · service worker (desde 1.6.6)
   Tiene que estar publicado en la misma carpeta que index.html; construir.py
   lo copia tal cual a llevu_web/.

   1. Abrir al instante: la portada (index.html) sale de la copia guardada
      en el teléfono y, al mismo tiempo, se trae la de internet para la
      próxima vez. Si cambió, le avisa a la página ('version-nueva'), que se
      recarga sola si la persona todavía no tocó nada.
   2. El código (app/llevu.<huella>.js, app/admin.<huella>.js) se guarda una vez y no
      se vuelve a pedir: cuando cambia, cambia el nombre. Las librerías,
      fuentes y logos (vendor/…, app/…) salen de la copia guardada y se
      refrescan de fondo, por si alguna vez cambian.
   3. Avisos: la notificación de "nueva solicitud" o "conductor asignado"
      queda fija, vibra y al tocarla trae la app al frente.

   No toca nada de otros sitios (Supabase, Google, teselas, Telegram): eso
   va directo a la red como siempre. Tampoco otras páginas de este sitio
   (admin.html, quito/…). */
const CACHE = 'llevu-1';
const PORTADA = new URL('./', self.registration.scope);

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  /* Solo las cachés propias: el sitio tiene otras páginas con las suyas */
  for (const k of await caches.keys()) if (k.startsWith('llevu-') && k !== CACHE) await caches.delete(k);
  if (self.registration.navigationPreload) { try { await self.registration.navigationPreload.enable(); } catch (_) {} }
  await self.clients.claim();
})()));

const esPortada = url => url.origin === PORTADA.origin &&
  (url.pathname === PORTADA.pathname || url.pathname === PORTADA.pathname + 'index.html');
const esPropio = url => url.origin === PORTADA.origin && /\/(app|vendor)\/[^/]+$/.test(url.pathname);
const CODIGO = /\/app\/(llevu|admin)\.[0-9a-f]+\.js$/;

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (req.mode === 'navigate') {
    if (esPortada(url)) e.respondWith(portada(e));
    /* Otras páginas del sitio (admin.html, quito/…): directo de internet,
       aprovechando la petición que el navegador ya adelantó */
    else e.respondWith((async () => {
      try { const r = await e.preloadResponse; if (r) return r; } catch (_) {}
      return fetch(req);
    })());
    return;
  }
  if (esPropio(url)) e.respondWith(CODIGO.test(url.pathname) ? codigo(req) : guardado(e, req));
});

async function portada(e) {
  const cache = await caches.open(CACHE);
  const guardada = await cache.match(PORTADA.href);
  /* Copia del texto ANTES de entregar la guardada: después ya no se puede leer */
  const antesP = guardada ? guardada.clone().text() : Promise.resolve(null);
  const deRed = (async () => {
    let r = null;
    try { r = await e.preloadResponse; } catch (_) {}
    if (!r) r = await fetch(PORTADA.href, { cache: 'no-cache', credentials: 'same-origin' });
    if (r && r.ok && r.type === 'basic' && !r.redirected) {
      const nueva = await r.clone().text();
      const antes = await antesP;
      await cache.put(PORTADA.href, new Response(nueva, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
      if (antes !== null && antes !== nueva) await avisar(e, 'version-nueva');
    }
    return r;
  })();
  if (guardada) {
    e.waitUntil(deRed.catch(() => {}));
    return guardada;
  }
  /* Primera vez: de internet (y queda guardada para la próxima) */
  try { return await deRed; } catch (_) { return Response.error(); }
}

async function avisar(e, tipo) {
  let lista = [];
  if (e.resultingClientId) {
    /* La página recién abierta puede tardar un instante en existir */
    for (let i = 0; i < 20 && !lista.length; i++) {
      const c = await self.clients.get(e.resultingClientId);
      if (c) lista = [c]; else await new Promise(ok => setTimeout(ok, 100));
    }
  }
  if (!lista.length) lista = await self.clients.matchAll({ type: 'window' });
  lista.forEach(c => c.postMessage({ tipo }));
}

/* app/llevu.<huella>.js: nunca cambia con el mismo nombre */
async function codigo(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req, { ignoreSearch: true });
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok && r.type === 'basic') {
    /* Se van las versiones viejas del código */
    const ruta = new URL(req.url).pathname, cual = ruta.match(CODIGO)[1];
    for (const k of await cache.keys()) {
      const u = new URL(k.url), m = u.pathname.match(CODIGO);
      if (m && m[1] === cual && u.pathname !== ruta) await cache.delete(k);
    }
    await cache.put(req, r.clone());
  }
  return r;
}

/* Librerías, fuentes y logos: la copia guardada al instante y, de fondo,
   la de internet para la próxima vez */
async function guardado(e, req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req, { ignoreSearch: true });
  const deRed = fetch(req).then(async r => {
    if (r.ok && r.type === 'basic') await cache.put(req, r.clone());
    return r;
  });
  if (hit) {
    e.waitUntil(deRed.catch(() => {}));
    return hit;
  }
  return deRed;
}

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    const lista = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of lista) {
      if ('focus' in c) return c.focus();
    }
    if (self.clients.openWindow) return self.clients.openWindow(self.registration.scope);
  })());
});
