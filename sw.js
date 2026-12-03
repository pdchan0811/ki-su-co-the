/* Service worker: lưu toàn bộ app vào máy để dùng khi mất mạng */
const CACHE="ksct-v1";
self.addEventListener("install",e=>{
  self.skipWaiting();
  e.waitUntil((async()=>{
    const c=await caches.open(CACHE);
    const list=await (await fetch("precache.json",{cache:"no-store"})).json();
    for(const u of list){ try{ if(!(await c.match(u))) await c.add(new Request(u,{cache:"reload"})); }catch(err){} }
  })());
});
self.addEventListener("activate",e=>{ e.waitUntil((async()=>{ for(const k of await caches.keys()) if(k!==CACHE&&k!=="ksct-fonts") await caches.delete(k); await self.clients.claim(); })()); });
async function rangeFrom(resp,range){
  const buf=await resp.arrayBuffer(), size=buf.byteLength;
  const m=/bytes=(\d*)-(\d*)/.exec(range)||[]; let start=m[1]?+m[1]:0, end=m[2]?+m[2]:size-1;
  if(!m[1]&&m[2]){ start=size-(+m[2]); end=size-1; }
  end=Math.min(end,size-1);
  return new Response(buf.slice(start,end+1),{status:206,headers:{"Content-Type":resp.headers.get("Content-Type")||"video/mp4","Content-Range":`bytes ${start}-${end}/${size}`,"Content-Length":String(end-start+1),"Accept-Ranges":"bytes"}});
}
self.addEventListener("fetch",e=>{
  const req=e.request, url=new URL(req.url);
  if(req.method!=="GET") return;
  if(url.pathname.startsWith("/api/")) return; /* AI luôn cần mạng */
  if(/fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)){
    e.respondWith(caches.open("ksct-fonts").then(async c=>{ const hit=await c.match(req); const net=fetch(req).then(r=>{ c.put(req,r.clone()); return r; }).catch(()=>hit); return hit||net; }));
    return;
  }
  if(url.origin!==location.origin) return;
  e.respondWith((async()=>{
    const c=await caches.open(CACHE);
    const key=url.pathname==="/"?"./":url.pathname.replace(/^\//,"");
    const hit=await c.match(decodeURIComponent(key))||await c.match(key)||await c.match(req,{ignoreSearch:true});
    const range=req.headers.get("range");
    if(hit) return range?rangeFrom(hit,range):hit;
    try{ const r=await fetch(req); if(r.ok&&r.status===200&&!range) c.put(req,r.clone()); return r; }
    catch(err){ if(req.mode==="navigate"){ const idx=await c.match("index.html"); if(idx) return idx; } throw err; }
  })());
});
