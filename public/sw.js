const CACHE_NAME = 'photo-gallery-v1';
const STATIC_CACHE = 'static-v1';
const DYNAMIC_CACHE = 'dynamic-v1';

const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/css/style.css',
  '/js/app.js',
  '/js/db.js',
  '/manifest.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => {
      return cache.addAll(STATIC_ASSETS);
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter(key => key !== STATIC_CACHE && key !== DYNAMIC_CACHE)
            .map(key => caches.delete(key))
      );
    })
  );
  return self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  
  if (request.url.includes('/api/')) {
    event.respondWith(
      fetch(request)
        .catch(() => new Response(JSON.stringify({ offline: true }), {
          headers: { 'Content-Type': 'application/json' }
        }))
    );
    return;
  }
  
  event.respondWith(
    caches.match(request).then((response) => {
      if (response) {
        return response;
      }
      
      return fetch(request).then((fetchResponse) => {
        if (!fetchResponse || fetchResponse.status !== 200 || fetchResponse.type !== 'basic') {
          return fetchResponse;
        }
        
        const responseToCache = fetchResponse.clone();
        caches.open(DYNAMIC_CACHE).then((cache) => {
          cache.put(request, responseToCache);
        });
        
        return fetchResponse;
      });
    }).catch(() => {
      if (request.destination === 'document') {
        return caches.match('/index.html');
      }
    })
  );
});

self.addEventListener('sync', (event) => {
  if (event.tag === 'sync-photos') {
    event.waitUntil(syncPhotos());
  }
});

async function syncPhotos() {
  const dbRequest = indexedDB.open('PhotoGalleryDB', 1);
  
  return new Promise((resolve, reject) => {
    dbRequest.onsuccess = async () => {
      const db = dbRequest.result;
      const transaction = db.transaction(['photos'], 'readonly');
      const objectStore = transaction.objectStore('photos');
      const index = objectStore.index('synced');
      const request = index.getAll(false);
      
      request.onsuccess = async () => {
        const pendingPhotos = request.result;
        
        for (const photo of pendingPhotos) {
          try {
            const response = await fetch('/api/photos', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(photo)
            });
            
            if (response.ok) {
              const updateTransaction = db.transaction(['photos'], 'readwrite');
              const updateStore = updateTransaction.objectStore('photos');
              photo.synced = true;
              updateStore.put(photo);
            }
          } catch (err) {
            console.error('Sync error:', err);
          }
        }
        
        if (pendingPhotos.length > 0) {
          const clients = await self.clients.matchAll();
          clients.forEach(client => {
            client.postMessage({ type: 'SYNC_COMPLETED' });
          });
          
          self.registration.showNotification('Fotografije sinkronizirane!', {
            body: `${pendingPhotos.length} fotografija uspješno poslano na server.`,
            icon: '/images/icon-192.png',
            badge: '/images/icon-192.png',
            tag: 'photo-sync'
          });
        }
        
        resolve();
      };
      
      request.onerror = () => reject(request.error);
    };
    
    dbRequest.onerror = () => reject(dbRequest.error);
  });
}