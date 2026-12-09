const KEY = 'hero-1080p-v1.mp4';
const SIZE = 90863192;
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/' + KEY) return new Response('Not found', {status: 404});
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', {status: 405, headers:{Allow:'GET, HEAD'}});
    const headers = new Headers({'Accept-Ranges':'bytes','Content-Type':'video/mp4','Cache-Control':'public, max-age=31536000, immutable','Access-Control-Allow-Origin':'*','X-Content-Type-Options':'nosniff'});
    const badRange = () => new Response(null,{status:416,headers:{'Content-Range':'bytes */'+SIZE,'Accept-Ranges':'bytes'}});
    let range;
    const raw = request.headers.get('Range');
    if (raw && request.method === 'GET') {
      const m = /^bytes=(\d*)-(\d*)$/.exec(raw);
      if (!m || (!m[1] && !m[2])) return badRange();
      let start,end;
      if (!m[1]) { const suffix=Number(m[2]); if (!Number.isSafeInteger(suffix)||suffix<=0) return badRange(); start=Math.max(0,SIZE-suffix); end=SIZE-1; }
      else {start=Number(m[1]); end=m[2]?Math.min(Number(m[2]),SIZE-1):SIZE-1;}
      if (!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>=SIZE||end<start) return badRange();
      range={offset:start,length:end-start+1};
    }
    const object = request.method === 'HEAD' ? await env.MEDIA.head(KEY) : await env.MEDIA.get(KEY,range?{range}:undefined);
    if (!object) return new Response('Not found',{status:404});
    if (object.size !== SIZE) return new Response('Media size mismatch',{status:503});
    headers.set('ETag',object.httpEtag);
    headers.set('Content-Length',String(range?range.length:object.size));
    if(range) headers.set('Content-Range','bytes '+range.offset+'-'+(range.offset+range.length-1)+'/'+object.size);
    return new Response(request.method==='HEAD'?null:object.body,{status:range?206:200,headers});
  }
};
