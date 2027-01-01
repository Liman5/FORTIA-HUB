const CACHE_NAME = 'fortia-hub-cache-v15';
const OFFLINE_LIBRARY = '/offline-library.html';
const OFFLINE_LIBRARY_ASSETS = [OFFLINE_LIBRARY, '/offline-library.js'];
const OFFLINE_PDF_ASSETS = ['/offline-reader/pdf.min.mjs', '/offline-reader/pdf.worker.min.mjs'];
const PUBLIC_PAGE_CACHE = CACHE_NAME + '-public-pages';
const PUBLIC_PAGE_TTL = 12 * 60 * 60 * 1000;
const PUBLIC_PAGE_PATHS = new Set([
  '/', '/about', '/academy', '/academy/categories', '/blog', '/decouvrir',
  '/enterprises', '/freelances', '/marketplace', '/marketplace/categories', '/services',
]);
const PRECACHE_ASSETS = [


  '/manifest.json',
  '/favicon.svg',
  '/favicon.png',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/maskable-icon-512x512.png',
  '/apple-touch-icon.png'
];

// Offline Fallback HTML
const OFFLINE_URL_RESPONSE = `
<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Mode Hors Ligne - FORTIA HUB</title>
  <style>
    body {
      margin: 0;
      padding: 0;
      background-color: #021231;
      color: #F8FAFC;
      font-family: system-ui, -apple-system, sans-serif;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      text-align: center;
      padding: 24px;
    }
    .card {
      background: #011D46;
      border: 1px solid rgba(214, 158, 37, 0.4);
      border-radius: 16px;
      padding: 32px 24px;
      max-width: 400px;
      box-shadow: 0 10px 30px rgba(0,0,0,0.5);
    }
    .logo {
      width: 64px;
      height: 64px;
      margin: 0 auto 16px;
      background: #D69E25;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: 900;
      font-size: 28px;
      color: #021231;
    }
    h1 {
      font-size: 20px;
      color: #D69E25;
      margin: 0 0 12px;
    }
    p {
      font-size: 14px;
      color: #94A3B8;
      line-height: 1.5;
      margin: 0 0 20px;
    }
    button {
      background: #D69E25;
      color: #021231;
      border: none;
      padding: 12px 24px;
      border-radius: 8px;
      font-weight: 800;
      cursor: pointer;
      font-size: 14px;
    }
    button:hover {
      background: #FADF72;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="logo">F</div>
    <h1>Mode Hors-Ligne (FORTIA HUB)</h1>
    <p>Vous êtes actuellement hors ligne. Certaines pages publiques consultées récemment restent accessibles. Reconnectez-vous à Internet pour charger les données récentes.</p>
    <p><a style="color:#FADF72;font-weight:bold" href="/offline-library.html">Ouvrir mes supports téléchargés</a></p>
    <button onclick="window.location.reload()">Réessayer la connexion</button>
  </div>
</body>
</html>
`;

// Install Event
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      console.log('[SW] Pre-caching core PWA shell');
      return cache.addAll(PRECACHE_ASSETS).catch((err) => {
        console.warn('[SW] Pre-cache partial warning:', err);
      });
    }).then(async () => {
      const cache=await caches.open(CACHE_NAME);
      // These are static reader code/assets, never a user document, profile or API result.
      await cache.addAll(OFFLINE_LIBRARY_ASSETS.map(path=>new Request(path,{credentials:'omit',cache:'reload'})));
      // PDF playback is independent of the tiny shell. A failed PDF prefetch must not block audio/video.
      await cache.addAll(OFFLINE_PDF_ASSETS.map(path=>new Request(path,{credentials:'omit',cache:'reload'}))).catch(()=>{});
      await self.skipWaiting();
    })
  );
});

// Activate Event
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cache) => {
          if (cache.startsWith('fortia-hub-cache-') && cache !== CACHE_NAME && cache !== PUBLIC_PAGE_CACHE) {
            console.log('[SW] Deleting old cache version:', cache);
            return caches.delete(cache);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

function fallbackPage() {
  return new Response(OFFLINE_URL_RESPONSE, {
    status: 503,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

async function offlineLibraryPage() {
  try {
    const cache = await caches.open(CACHE_NAME);
    const shell = await cache.match(new URL(OFFLINE_LIBRARY, self.location.origin).href);
    if (shell) return shell;
  } catch {}
  return fallbackPage();
}

function publicAsset(url, request) {
  if (request.headers.has('Authorization') || request.headers.has('RSC') || url.search) return false;
  return PRECACHE_ASSETS.includes(url.pathname) || OFFLINE_LIBRARY_ASSETS.includes(url.pathname) ||
    OFFLINE_PDF_ASSETS.includes(url.pathname) || url.pathname.startsWith('/_next/static/');
}
function publicPageRequest(url, request) {
  return PUBLIC_PAGE_PATHS.has(url.pathname) && !url.search &&
    !request.headers.has('Authorization') && !request.headers.has('RSC');
}

function isPublicHtml(url, response) {
  const policy = response.headers.get('Cache-Control') || '';
  return response.status === 200 && !response.redirected && response.url === url.href &&
    /(?:^|,)\s*public\s*(?:,|$)/i.test(policy) &&
    !/(?:private|no-store)/i.test(policy) &&
    !/(?:cookie|authorization|\*)/i.test(response.headers.get('Vary') || '') &&
    !response.headers.has('Set-Cookie') &&
    /^text\/html(?:;|$)/i.test(response.headers.get('Content-Type') || '');
}

async function savePublicPage(url, response) {
  if (!isPublicHtml(url, response)) {
    // Do not keep an older snapshot after a page becomes private, moves or
    // is removed. A transient upstream outage does not revoke public access.
    if (response.status < 500) {
      const cache = await caches.open(PUBLIC_PAGE_CACHE);
      await cache.delete(url.href);
    }
    return;
  }
  const copy = response.clone();
  const headers = new Headers(copy.headers);
  headers.set('X-Fortia-Offline-Saved-At', String(Date.now()));
  // A fetched response's stream has already been decoded by Fetch.
  headers.delete('Content-Encoding');
  headers.delete('Content-Length');
  const cache = await caches.open(PUBLIC_PAGE_CACHE);
  await cache.put(url.href, new Response(copy.body, { status: 200, headers }));
}

async function publicOfflinePage(url) {
  try {
    const cache = await caches.open(PUBLIC_PAGE_CACHE);
    const cached = await cache.match(url.href);
    const savedAt = Number(cached?.headers.get('X-Fortia-Offline-Saved-At'));
    const age = Date.now() - savedAt;
    if (cached && savedAt > 0 && age >= 0 && age <= PUBLIC_PAGE_TTL) return cached;
    if (cached) await cache.delete(url.href);
  } catch {}
  return fallbackPage();
}

// Public, anonymous HTML only, for revisits when the connection is unavailable.
// Never persist a session navigation or an API response.
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  // Private workspaces, RSC and API queries bypass the browser HTTP cache.
  const memberShell = ["/library","/member","/messages","/cart","/assistance"].some(path=>url.pathname===path||url.pathname.startsWith(path+"/"));
  if (memberShell && request.mode === "navigate") {
    // Do not store personalized HTML, just return the same public shell.
    event.respondWith(fetch(request,{cache:"no-store"}).catch(offlineLibraryPage));
    return;
  }
  const privatePath = ['/formation-accompagnee','/assistance','/instructor/protection','/admin/assistance',
    '/api/academy/protection','/api/admin/protection','/api/protection','/api/fortia-protection','/api/assistance','/api/admin/assistance']
    .some(path => url.pathname === path || url.pathname.startsWith(path + '/'));
  if (privatePath) {
    event.respondWith(fetch(request,{cache:'no-store'}).catch(() =>
      request.mode === 'navigate' ? fallbackPage() : Response.error()));
    return;
  }
  if (url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') {
    if (url.pathname === OFFLINE_LIBRARY) {
      event.respondWith((async () => {
        const cache=await caches.open(CACHE_NAME);
        return await cache.match(new URL(OFFLINE_LIBRARY,self.location.origin).href) || fetch(request);
      })().catch(fallbackPage));
      return;
    }
    if (!publicPageRequest(url, request)) {
      event.respondWith(fetch(request).catch(fallbackPage));
      return;
    }
    // Only public, non-personalized routes use the anonymous request. An
    // unexpected redirect is served via the original request, not written.
    const network = fetch(url.href, {
      credentials: 'omit', redirect: 'manual', headers: { Accept: 'text/html' },
    });
    event.waitUntil(network.then((response) => savePublicPage(url, response)).catch(() => {}));
    event.respondWith(network.then((response) => (
      isPublicHtml(url, response) || response.status >= 500 ? response : fetch(request)
    )).catch(() => url.pathname === "/" ? offlineLibraryPage() : publicOfflinePage(url)));
    return;
  }
  if (!['script', 'style', 'image', 'font', 'manifest','worker'].includes(request.destination) || !publicAsset(url,request)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const key=url.href;
    const cached = await cache.match(key);
    if (cached) return cached;
    const response = await fetch(key,{credentials:'omit'});
    const policy=response.headers.get('Cache-Control')||'';
    const vary=response.headers.get('Vary')||'';
    if (response.ok && !response.redirected && !response.headers.has('Set-Cookie') &&
        !/(?:cookie|authorization|\*)/i.test(vary) && !/(?:private|no-store)/i.test(policy)) {
      await cache.put(key, response.clone()).catch(() => {});
    }
    return response;
  })());
});

// Listen for SKIP_WAITING from client
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

const NOTIFICATION_PATHS = {
  academy: '/academy', marketplace: '/marketplace', vendor: '/vendor',
  services: '/services', member: '/member', notifications: '/notifications',
  instructor: '/instructor', blog: '/blog',
};

function pushDestination(data) {
  if (typeof data.url === 'string' && data.url) {
    try {
      const target = new URL(data.url, self.location.origin);
      const fortiaHost = ['fortiahub.com', 'www.fortiahub.com'];
      if (target.origin === self.location.origin ||
          (target.protocol === 'https:' && fortiaHost.includes(target.host) && fortiaHost.includes(self.location.host))) {
        if (!target.pathname.startsWith('//')) return target.pathname + target.search + target.hash;
      }
    } catch {}
  }
  if (typeof data.linkTab === 'string') {
    const split=data.linkTab.indexOf(':');
    const kind=data.linkTab.slice(0,split), id=data.linkTab.slice(split+1);
    if (split > 0 && /^[a-zA-Z0-9_-]{1,128}$/.test(id)) {
      if (kind === 'messages') return '/messages?c=' + encodeURIComponent(id);
      if (kind === 'assistance') return '/assistance?c=' + encodeURIComponent(id);
      if (kind === 'protection') return '/formation-accompagnee/' + encodeURIComponent(id);
    }
  }
  return Object.prototype.hasOwnProperty.call(NOTIFICATION_PATHS, data.linkTab)
    ? NOTIFICATION_PATHS[data.linkTab] : '/notifications';
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(pushDestination(event.notification.data || {}), self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const same = windows.find((client) => client.url === target && typeof client.focus === 'function');
    if (same) return same.focus();
    for (const client of windows) {
      if (typeof client.navigate !== 'function') continue;
      try {
        const moved = await client.navigate(target);
        if (moved && typeof moved.focus === 'function') return moved.focus();
      } catch {}
    }
    return self.clients.openWindow(target);
  })());
});

// Clôture : marque simplement la notification comme fermée
self.addEventListener('notificationclose', (event) => {
  event.notification.close();
});

// Réception push (Web Push standard / VAPID + Firebase Cloud Messaging)
self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = (event.data ? event.data.json() : {}) || {};
  } catch (e) {
    payload = { title: 'FORTIA HUB', body: event.data ? event.data.text() : '' };
  }
  // Compatibilité : Web Push VAPID (title/body à la racine) ET FCM
  // (notification.title / notification.body + data.url).
  const notification = payload.notification || {};
  const data = payload.data || {};
  const title = data.title || payload.title || notification.title || 'FORTIA HUB';
  const body = data.body || payload.body || notification.body || '';
  const url = payload.url || data.url || (payload.fcmOptions && payload.fcmOptions.link) || '';
  const tag = payload.tag || data.tag || '';
  const options = {
    body,
    icon: notification.icon || payload.icon || '/pwa-192x192.png',
    badge: '/pwa-96x96.png',
    // tag vide = notifications empilées (une par message) au lieu de se
    // remplacer ; renotify n'est valide que si un tag est fourni.
    ...(tag ? { tag, renotify: false } : {}),
    vibrate: [120, 60, 120],
    silent: false,
    data: { url, linkTab: payload.linkTab || data.linkTab || '' },
  };
  event.waitUntil(
    (async () => {
      try {
        await self.registration.showNotification(title, options);
      } catch (e) {
        // Option non supportée par le navigateur → notification minimale
        // (on ne perd JAMAIS l'affichage de la notification).
        await self.registration.showNotification(title, {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-96x96.png',
          ...(tag ? { tag } : {}), data: options.data,
        });
      }
    })()
  );
});
