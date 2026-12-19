'use strict';
const PREFIX='daily-meds-shell-';
const VERSION=PREFIX+'1.0.1';
const files=['./','./app.js','./style.css','./logic.js','./lake.svg','./mom.svg','./dad.svg','./icon-180.png','./icon-192.png','./icon-512.png','./manifest.webmanifest'];
const absolute=path=>new URL(path,self.registration.scope).href;
self.addEventListener('install',e=>e.waitUntil((async()=>{
  const cache=await caches.open(VERSION);
  await Promise.all(files.map(async f=>{
    const r=await fetch(absolute(f),{cache:'reload'});
    if(!r.ok||r.redirected||(f.endsWith('.js')&&!/javascript/.test(r.headers.get('content-type')||'')))throw Error('App shell unavailable');
    await cache.put(absolute(f),r);
  }));
  await self.skipWaiting();
})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  const old=(await caches.keys()).filter(k=>k.startsWith(PREFIX)&&k!==VERSION);
  await Promise.all(old.map(k=>caches.delete(k)));
  await self.clients.claim();
})()));
self.addEventListener('fetch',e=>{
  const request=e.request;
  const url=new URL(request.url);
  if(request.method!=='GET'||url.origin!==self.location.origin)return;
  url.search='';url.hash='';
  if(url.href===absolute('./index.html'))url.href=absolute('./');
  if(!files.some(f=>absolute(f)===url.href))return;
  e.respondWith((async()=>{
    const cache=await caches.open(VERSION);
    return await cache.match(url.href)||fetch(request);
  })());
});
