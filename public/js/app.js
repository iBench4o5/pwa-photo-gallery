let deferredPrompt;
let cameraStream = null;

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js')
    .then(reg => console.log('Service Worker registriran'))
    .catch(err => console.error('SW greška:', err));
  
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data.type === 'SYNC_COMPLETED') {
      loadPhotos();
    }
  });
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  document.getElementById('install-banner').classList.remove('hidden');
});

document.getElementById('install-btn').addEventListener('click', async () => {
  if (deferredPrompt) {
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    console.log('Install outcome:', outcome);
    deferredPrompt = null;
    document.getElementById('install-banner').classList.add('hidden');
  }
});

document.getElementById('dismiss-btn').addEventListener('click', () => {
  document.getElementById('install-banner').classList.add('hidden');
});

function updateOnlineStatus() {
  const status = document.getElementById('status');
  if (navigator.onLine) {
    status.textContent = 'Online';
    status.className = 'status online';
    syncPendingPhotos();
  } else {
    status.textContent = 'Offline';
    status.className = 'status offline';
  }
}

window.addEventListener('online', updateOnlineStatus);
window.addEventListener('offline', updateOnlineStatus);

async function initApp() {
  await openDB();
  updateOnlineStatus();
  await loadPhotos();
  
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    document.getElementById('no-camera-support').classList.remove('hidden');
    document.getElementById('camera-btn').disabled = true;
  }
}

document.getElementById('camera-btn').addEventListener('click', async () => {
  const video = document.getElementById('camera-preview');
  const cameraBtn = document.getElementById('camera-btn');
  
  if (cameraStream) {
    const canvas = document.getElementById('canvas');
    const context = canvas.getContext('2d');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    context.drawImage(video, 0, 0);
    
    const dataURL = canvas.toDataURL('image/jpeg', 0.8);
    
    cameraStream.getTracks().forEach(track => track.stop());
    cameraStream = null;
    video.classList.add('hidden');
    cameraBtn.textContent = 'Uslikaj';
    
    await savePhoto(dataURL);
  } else {
    try {
      cameraStream = await navigator.mediaDevices.getUserMedia({ 
        video: { facingMode: 'environment' },
        audio: false 
      });
      video.srcObject = cameraStream;
      video.classList.remove('hidden');
      cameraBtn.textContent = 'Snimi fotografiju';
    } catch (err) {
      console.error('Camera error:', err);
      alert('Ne mogu pristupiti kameri: ' + err.message);
    }
  }
});

async function savePhoto(dataURL) {
  const photo = {
    data: dataURL,
    timestamp: Date.now(),
    synced: false
  };
  
  const id = await addPhoto(photo);
  photo.id = id;
  
  displayPhoto(photo);
  
  if (navigator.onLine) {
    syncPhotoToServer(photo);
  } else {
    if ('serviceWorker' in navigator && 'SyncManager' in window) {
      const registration = await navigator.serviceWorker.ready;
      await registration.sync.register('sync-photos');
    }
  }
}

async function syncPhotoToServer(photo) {
  const status = document.getElementById('status');
  status.textContent = 'Sinkroniziram...';
  status.className = 'status syncing';
  
  try {
    const response = await fetch('/api/photos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(photo)
    });
    
    if (response.ok) {
      await updatePhoto(photo.id, { synced: true });
      updatePhotoDisplay(photo.id, true);
      updateOnlineStatus();
      
      if ('serviceWorker' in navigator && Notification.permission === 'granted') {
        navigator.serviceWorker.ready.then(registration => {
          registration.showNotification('Fotografija sinkronizirana!', {
            body: 'Tvoja fotografija je uspješno spremljena na server.',
            icon: '/images/icon-192.png',
            badge: '/images/icon-192.png',
            tag: 'photo-sync'
          });
        });
      }
    }
  } catch (err) {
    console.error('Sync error:', err);
    updateOnlineStatus();
  }
}

async function syncPendingPhotos() {
  const pending = await getPendingPhotos();
  for (const photo of pending) {
    await syncPhotoToServer(photo);
  }
}

async function loadPhotos() {
  const photos = await getAllPhotos();
  const gallery = document.getElementById('gallery');
  gallery.innerHTML = '';
  photos.reverse().forEach(photo => displayPhoto(photo));
}

function displayPhoto(photo) {
  const gallery = document.getElementById('gallery');
  const card = document.createElement('div');
  card.className = 'photo-card';
  card.dataset.id = photo.id;
  
  const img = document.createElement('img');
  img.src = photo.data;
  
  const info = document.createElement('div');
  info.className = photo.synced ? 'photo-info synced' : 'photo-info pending';
  const date = new Date(photo.timestamp).toLocaleString('hr-HR');
  info.textContent = photo.synced ? `✓ Sinkronizirano - ${date}` : `Pending - ${date}`;
  
  card.appendChild(img);
  card.appendChild(info);
  gallery.insertBefore(card, gallery.firstChild);
}

function updatePhotoDisplay(id, synced) {
  const card = document.querySelector(`.photo-card[data-id="${id}"]`);
  if (card) {
    const info = card.querySelector('.photo-info');
    if (synced) {
      info.className = 'photo-info synced';
      const date = new Date().toLocaleString('hr-HR');
      info.textContent = `Sinkronizirano - ${date}`;
    }
  }
}

if ('Notification' in window && Notification.permission === 'default') {
  Notification.requestPermission();
}

initApp();