import https from 'https';
import fs from 'fs';

https.get('https://placehold.co/192x192/4f46e5/ffffff.png?text=Vote', (res) => {
  res.pipe(fs.createWriteStream('public/icon-192.png'));
});
https.get('https://placehold.co/512x512/4f46e5/ffffff.png?text=Vote', (res) => {
  res.pipe(fs.createWriteStream('public/icon-512.png'));
});
