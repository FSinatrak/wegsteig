// Service Worker für die Web-App "Wegenetz Windischeschenbach"
//
// Grundsatz: IMMER zuerst das Netz fragen (damit neue App-Versionen und eine neue
// wegenetz-v2.json sofort ankommen) – nur wenn kein Netz da ist oder es zu lange
// dauert, wird die zuletzt geladene Kopie aus dem Zwischenspeicher genommen.
// So funktioniert die App auch im Wald ohne Empfang, zeigt aber nie absichtlich
// einen alten Stand, wenn ein neuer erreichbar ist.
//
// Version 2: neuer Cache-Name (ersetzt den Speicher der alten Version auf allen
// Geräten), Kartenbibliothek Leaflet und Kartenkacheln der Bayerischen
// Vermessungsverwaltung werden für die Nutzung ohne Empfang mitgespeichert.

const CACHE = 'wegenetz-v2';
const TILE_CACHE = 'wegenetz-kacheln-1'; // eigener Speicher für Kartenkacheln
const MAX_TILES = 400;                   // ältere Kacheln werden danach gelöscht
const CORE = ['./', './index.html', './wegenetz-v2.json', './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png'];
const NET_TIMEOUT_MS = 4000; // bei schwachem Empfang nicht ewig warten

self.addEventListener('install', (e)=>{
  // einzeln laden: fehlt eine Datei, werden die übrigen trotzdem gespeichert
  e.waitUntil(caches.open(CACHE).then(c=>Promise.all(CORE.map(u=>c.add(u).catch(()=>{})))));
  self.skipWaiting();
});

self.addEventListener('activate', (e)=>{
  e.waitUntil(
    caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE && k!==TILE_CACHE).map(k=>caches.delete(k))))
      .then(()=>self.clients.claim())
  );
});

// Anfrage ohne ?t=... speichern, damit die wegenetz-v2.json immer unter einem Schlüssel liegt
function cacheKey(req){
  const u = new URL(req.url);
  u.search = '';
  return u.toString();
}

function withTimeout(promise, ms){
  return new Promise((resolve, reject)=>{
    const t = setTimeout(()=>reject(new Error('timeout')), ms);
    promise.then(v=>{ clearTimeout(t); resolve(v); }, err=>{ clearTimeout(t); reject(err); });
  });
}

async function networkFirst(req){
  const cache = await caches.open(CACHE);
  try{
    const res = await withTimeout(fetch(req), NET_TIMEOUT_MS);
    if(res && res.ok) cache.put(cacheKey(req), res.clone());
    return res;
  }catch(err){
    const hit = await cache.match(cacheKey(req)) || (req.mode==='navigate' ? await cache.match('./index.html') : null);
    if(hit) return hit;
    throw err;
  }
}

// Schriften und Kartenbibliothek von fremden Servern: aus dem Speicher, im Hintergrund auffrischen
async function staleWhileRevalidate(req){
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  const net = fetch(req).then(res=>{ if(res && (res.ok || res.type==='opaque')) cache.put(req, res.clone()); return res; }).catch(()=>null);
  return hit || (await net) || Response.error();
}

// Kartenkacheln: ändern sich kaum – erst aus dem Speicher, sonst laden und merken
let tilePuts = 0;
async function tileCacheFirst(req){
  const cache = await caches.open(TILE_CACHE);
  const hit = await cache.match(req);
  if(hit) return hit;
  const res = await fetch(req);
  if(res && (res.ok || res.type==='opaque')){
    await cache.put(req, res.clone());
    if(++tilePuts % 25 === 0) trimTiles(cache);
  }
  return res;
}
async function trimTiles(cache){
  const keys = await cache.keys();
  for(let i=0; i < keys.length - MAX_TILES; i++) await cache.delete(keys[i]); // älteste zuerst
}

self.addEventListener('fetch', (e)=>{
  const req = e.request;
  if(req.method !== 'GET') return;
  const url = new URL(req.url);
  if(url.origin === self.location.origin){
    e.respondWith(networkFirst(req));
  } else if(/fonts\.(googleapis|gstatic)\.com$/.test(url.hostname) || url.hostname==='cdnjs.cloudflare.com'){
    e.respondWith(staleWhileRevalidate(req));
  } else if(/^wmtsod\d\.bayernwolke\.de$/.test(url.hostname)){
    e.respondWith(tileCacheFirst(req));
  }
  // alles andere (z. B. Google-Maps-Links) normal laufen lassen
});
