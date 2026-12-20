const CACHE_NAME = 'fortia-hub-cache-v10';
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
    <p>Vous êtes actuellement hors ligne. Vos contenus précédemment consultés restent accessibles. Reconnectez-vous à Internet pour charger les données récentes.</p>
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
    }).then(() => self.skipWaiting())
  );
});

// Activate Event
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cache) => {
          if (cache.startsWith('fortia-hub-cache-') && cache !== CACHE_NAME) {
            console.log('[SW] Deleting old cache version:', cache);
            return caches.delete(cache);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Cache only static assets, never account HTML or application data.
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => new Response(OFFLINE_URL_RESPONSE, {
      status: 503,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    })));
    return;
  }
  if (!['script', 'style', 'image', 'font', 'manifest'].includes(request.destination) || url.search) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    if (response.ok && !/(?:private|no-store)/i.test(response.headers.get('Cache-Control') || '')) {
      await cache.put(request, response.clone()).catch(() => {});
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
  if (typeof data.linkTab === 'string' && data.linkTab.startsWith('messages:')) {
    return '/messages?c=' + encodeURIComponent(data.linkTab.slice(9));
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
