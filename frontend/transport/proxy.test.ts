// @vitest-environment node
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { gatewayRequest, proxyRequest } from './proxy';
import gateway from '../api/gateway';

let server: Server, upstream: string;
beforeAll(async()=>{
  server=createServer(async(request,response)=>{
    const url=new URL(request.url!,'http://fixture.test');
    if(url.pathname.endsWith('/redirect-external')) { response.writeHead(307,{Location:'https://external.test/leak'});response.end();return; }
    if(url.pathname.endsWith('/redirect-local')) { response.writeHead(307,{Location:'/api/v1/result?q=1'});response.end();return; }
    if(url.pathname.endsWith('/slow')) { setTimeout(()=>{response.end('late');},100);return; }
    const chunks:Buffer[]=[];for await(const chunk of request)chunks.push(Buffer.from(chunk));
    if(url.pathname.endsWith('/cookies'))response.setHeader('Set-Cookie',['jdp-transport-a=probe-a; Path=/; HttpOnly; SameSite=Lax','jdp-transport-b=probe-b; Max-Age=0; Path=/; HttpOnly','unexpected-session=never-forward; Path=/']);
    response.writeHead(url.pathname.endsWith('/error')?422:200,{'Content-Type':'application/json','Cache-Control':'public, max-age=9999'});
    response.end(JSON.stringify({method:request.method,path:url.pathname,query:[...url.searchParams.entries()],body:Buffer.concat(chunks).toString(),authorization:request.headers.authorization,origin:request.headers.origin,cookie:request.headers.cookie,untrusted:request.headers['x-forwarded-host']}));
  });
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  upstream=`http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async()=>{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));});

describe('proxy core against a real local HTTP fixture',()=>{
  it.each(['GET','POST','PUT','PATCH','DELETE','OPTIONS'])('preserves %s, query, body and allowed headers',async(method)=>{
    const response=await proxyRequest(new Request('http://application.test/api/v1/items?q=um%20conto&q=dois&target=https://evil.test',{method,body:method==='GET'?undefined:JSON.stringify({demo:'olá'}),headers:{Authorization:'Bearer synthetic-test-only',Origin:'http://application.test','Content-Type':'application/json','Cookie':'sb-secret=never-forward','X-Forwarded-Host':'evil.test'}}),{upstream,development:true});
    const result=await response.json();
    expect(response.status).toBe(200);expect(result.method).toBe(method);expect(result.path).toBe('/api/v1/items');
    expect(result.query).toContainEqual(['q','um conto']);expect(result.query).toContainEqual(['q','dois']);
    expect(result.body).toBe(method==='GET'?'':JSON.stringify({demo:'olá'}));
    expect(result.authorization).toBe('Bearer synthetic-test-only');expect(result.cookie).toBeUndefined();expect(result.untrusted).toBeUndefined();
    expect(response.headers.get('cache-control')).toBe('private, no-store');expect(response.headers.get('vercel-cdn-cache-control')).toBe('no-store');
  });
  it('preserves HEAD status and headers without returning a body',async()=>{
    const response=await proxyRequest(new Request('http://app.test/api/v1/items',{method:'HEAD'}),{upstream,development:true});expect(response.status).toBe(200);expect(await response.text()).toBe('');
  });
  it('preserves error status and rejects external redirects',async()=>{
    expect((await proxyRequest(new Request('http://app.test/api/v1/error'),{upstream,development:true})).status).toBe(422);
    const rejected=await proxyRequest(new Request('http://app.test/api/v1/redirect-external'),{upstream,development:true});expect(rejected.status).toBe(502);expect(rejected.headers.get('location')).toBeNull();
    const local=await proxyRequest(new Request('http://app.test/api/v1/redirect-local'),{upstream,development:true});expect(local.status).toBe(307);expect(local.headers.get('location')).toBe('/api/v1/result?q=1');
  });
  it('round-trips only inert diagnostic cookies and keeps multiple Set-Cookie headers',async()=>{
    const response=await proxyRequest(new Request('http://app.test/api/v1/transport/cookies',{headers:{Cookie:'sb-token=secret; jdp-transport-a=probe-a; other=private'}}),{upstream,development:true});
    expect((await response.json()).cookie).toBe('jdp-transport-a=probe-a');expect(response.headers.getSetCookie()).toHaveLength(2);expect(response.headers.getSetCookie()[1]).toContain('Max-Age=0');
    const ordinary=await proxyRequest(new Request('http://app.test/api/v1/items'),{upstream,development:true});expect(ordinary.headers.getSetCookie()).toHaveLength(0);
  });
  it('fails closed on absent/unsafe upstream, traversal, oversized body and timeout',async()=>{
    const request=()=>new Request('https://app.test/api/v1/items');
    for(const value of [undefined,'http://external.test','https://user:password@external.test','https://external.test/path','https://external.test?target=x','https://app.test'])expect((await proxyRequest(request(),{upstream:value})).status).toBe(503);
    expect((await proxyRequest(new Request('http://app.test/api/v1/%252e%252e/secret'),{upstream,development:true})).status).toBe(404);
    expect((await proxyRequest(new Request('http://app.test/api/v1/items',{method:'POST',body:'x',headers:{'Content-Length':'5000000'}}),{upstream,development:true})).status).toBe(413);
    expect((await proxyRequest(new Request('http://app.test/api/v1/slow'),{upstream,development:true,timeoutMs:10})).status).toBe(504);
  });
});

describe('Vercel rewrite adapter (URL contract only, not a deployed Vercel runtime)',()=>{
  it('places the API before SPA fallback and excludes all API routes from HTML fallback',()=>{
    const config=JSON.parse(readFileSync(resolve(import.meta.dirname,'../vercel.json'),'utf-8')) as {rewrites:{source:string;destination:string}[]};
    expect(config.rewrites[0]).toEqual({source:'/api/v1/:path*',destination:'/api/gateway?__jdp_path=:path*'});
    const spa=new RegExp('^'+config.rewrites[1].source+'$');
    for(const path of ['/api','/api/v1/transport/health','/api/gateway'])expect(spa.test(path)).toBe(false);
    for(const path of ['/','/perfil','/biblioteca','/historias/teste'])expect(spa.test(path)).toBe(true);
  });
  it('never guesses a production upstream and does not disclose configuration errors',async()=>{
    vi.stubEnv('JDP_PROXY_UPSTREAM',undefined);
    try {
      const response=await gateway.fetch(new Request('https://app.test/api/gateway?__jdp_path=transport/health'));
      expect(response.status).toBe(503);expect(await response.text()).not.toContain('process.env');
    } finally { vi.unstubAllEnvs(); }
  });
  it('reconstructs the fixed namespace and preserves repeated query values',()=>{
    const result=gatewayRequest(new Request('https://app.test/api/gateway?__jdp_path=transport/health&q=1&q=2'))!;
    expect(new URL(result.url).pathname).toBe('/api/v1/transport/health');expect(new URL(result.url).searchParams.getAll('q')).toEqual(['1','2']);expect(result.url).not.toContain('__jdp_path');
  });
  it('supports preserved original URLs and rejects route-parameter pollution',()=>{
    expect(gatewayRequest(new Request('https://app.test/api/v1/transport/health?__jdp_path=transport/health'))).not.toBeNull();
    for(const path of ['/api/gateway','/api/gateway?__jdp_path=items&__jdp_path=admin','/api/v1/items?__jdp_path=other','/api/gateway?__jdp_path=../secret'])expect(gatewayRequest(new Request('https://app.test'+path))).toBeNull();
  });
});
