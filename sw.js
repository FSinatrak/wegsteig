// Service Worker für die Web-App "Wegenetz Windischeschenbach"
//
// Grundsatz: IMMER zuerst das Netz fragen (damit neue App-Versionen und eine neue
// wegenetz.json sofort ankommen) – nur wenn kein Netz da ist oder es zu lange
// dauert, wird die zuletzt geladene Kopie aus dem Zwischenspeicher genommen.
// So funktioniert die App auch im Wald ohne Empfang, zeigt aber nie absichtlich
// einen alten Stand, wenn ein neuer erreichbar ist.

const CACHE = 'wegenetz-v1';
const CORE = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png'];
const NET_TIMEOUT_MS = 4000; // bei schwachem Empfang nicht ewig warten

self.addEventListener('install', (e)=>{
  e.waitUntil(caches.open(CACHE).then(c=>c.addAll(CORE)).catch(()=>{}));
  self.skipWaiting();
});

self.addEventListener('activate', (e)=>{
  e.waitUntil(
    caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k))))
      .then(()=>self.clients.claim())
  );
});

// Anfrage ohne ?t=... speichern, damit die wegenetz.json immer unter einem Schlüssel liegt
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

// Schriften u. Ä. von fremden Servern: aus dem Speicher, im Hintergrund auffrischen
async function staleWhileRevalidate(req){
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  const net = fetch(req).then(res=>{ if(res && (res.ok || res.type==='opaque')) cache.put(req, res.clone()); return res; }).catch(()=>null);
  return hit || (await net) || Response.error();
}

self.addEventListener('fetch', (e)=>{
  const req = e.request;
  if(req.method !== 'GET') return;
  const url = new URL(req.url);
  if(url.origin === self.location.origin){
    e.respondWith(networkFirst(req));
  } else if(/fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)){
    e.respondWith(staleWhileRevalidate(req));
  }
  // alles andere (z. B. Google-Maps-Links) normal laufen lassen
});
