const express = require('express');
const path = require('path');
const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.static('public'));
app.use(express.json({ limit: '50mb' }));

let pendingPhotos = [];

app.post('/api/photos', (req, res) => {
  const photo = req.body;
  photo.id = Date.now();
  photo.synced = true;
  pendingPhotos.push(photo);
  
  setTimeout(() => {
    if (global.clients) {
      global.clients.forEach(client => {
        client.write(`data: ${JSON.stringify({ type: 'photo-synced', photo })}\n\n`);
      });
    }
  }, 100);
  
  res.json({ success: true, photo });
});

app.get('/api/photos', (req, res) => {
  res.json(pendingPhotos);
});

global.clients = [];
app.get('/api/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  
  global.clients.push(res);
  
  req.on('close', () => {
    global.clients = global.clients.filter(client => client !== res);
  });
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});