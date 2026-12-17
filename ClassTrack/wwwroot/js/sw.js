self.addEventListener('install', () => {
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(self.clients.claim());
});

// Pass-through handler: satisfies PWA installability without caching auth/POST uploads
self.addEventListener('fetch', () => { });