import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import type { Plugin } from 'vite';
import { NO_STORE, proxyRequest } from './proxy';

/** A middleware proxy keeps Vite and the production gateway on one policy. */
export function sameOriginProxy(upstream='http://127.0.0.1:8000'): Plugin {
  return {
    name:'jdp-same-origin-api',
    configureServer(server) {
      server.middlewares.use((request: IncomingMessage,response: ServerResponse,next) => {
        if(!(request.url ?? '').startsWith('/api/')) { next(); return; }
        const controller = new AbortController();
        request.once('aborted',()=>controller.abort());
        void (async()=>{
          const init: RequestInit & {duplex?:'half'} = {method:request.method,headers:request.headers as Record<string,string>,signal:controller.signal};
          if(!['GET','HEAD'].includes(request.method ?? 'GET')) { init.body=Readable.toWeb(request) as ReadableStream<Uint8Array>;init.duplex='half'; }
          const address=server.httpServer?.address();
          const origin=address && typeof address==='object' ? `http://127.0.0.1:${address.port}` : 'http://127.0.0.1';
          const result=await proxyRequest(new Request(origin+request.url,init),{upstream,development:true});
          response.statusCode=result.status;
          result.headers.forEach((value,name)=>{if(name!=='set-cookie')response.setHeader(name,value);});
          const cookies=result.headers.getSetCookie();
          if(cookies.length)response.setHeader('Set-Cookie',cookies);
          response.end(Buffer.from(await result.arrayBuffer()));
        })().catch(()=>{
          response.writeHead(502,{...NO_STORE,'Content-Type':'application/json'});
          response.end(JSON.stringify({detail:{code:'api_transport_unavailable'}}));
        });
      });
    },
  };
}
