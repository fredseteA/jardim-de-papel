// @vitest-environment node
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer as createHttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { createServer, type ViteDevServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sameOriginProxy } from './viteProxy';

const root=resolve(import.meta.dirname,'..');
const backend=resolve(root,'../backend');
const python=resolve(backend,process.platform==='win32'?'.venv312/Scripts/python.exe':'.venv312/bin/python');
let child:ChildProcess|undefined, vite:ViteDevServer|undefined, origin:string;

async function unusedPort() {
  const server=createHttpServer();
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  const port=(server.address() as AddressInfo).port;
  await new Promise<void>(resolve=>server.close(()=>resolve()));return port;
}

describe.skipIf(!existsSync(python))('real Vite -> real FastAPI, no database or Supabase access',()=>{
  beforeAll(async()=>{
    const port=await unusedPort();
    vite=await createServer({root,configFile:false,plugins:[sameOriginProxy(`http://127.0.0.1:${port}`)],server:{host:'127.0.0.1',port:0},logLevel:'silent'});
    await vite.listen();origin=`http://127.0.0.1:${(vite.httpServer!.address() as AddressInfo).port}`;
    child=spawn(python,['-B','-m','uvicorn','app.main:app','--host','127.0.0.1','--port',String(port),'--no-access-log'],{
      cwd:backend,windowsHide:true,stdio:'ignore',env:{...process.env,
        // Explícito: o backend/.env de desenvolvimento usa APP_ENV=local, que recusa o Supabase fictício abaixo.
        APP_ENV:'test',
        DATABASE_URL:'postgresql+psycopg://unused@127.0.0.1:1/test_transport_never_connect',
        SUPABASE_URL:'https://example.supabase.co',CORS_ORIGINS:JSON.stringify([origin]),
        TRANSPORT_DIAGNOSTICS_ENABLED:'true',TRANSPORT_DIAGNOSTICS_INSECURE_LOCAL:'true',READING_PROFILES_ENABLED:'false'},
    });
    const deadline=Date.now()+30_000;
    let ready=false;
    while(Date.now()<deadline) {
      if(child.exitCode!==null)throw new Error('Local FastAPI did not start; driver output intentionally not logged');
      try { ready=(await fetch(`${origin}/api/v1/transport/health`)).status===200; } catch { /* Startup only. */ }
      if(ready)break;await new Promise(resolve=>setTimeout(resolve,100));
    }
    expect(ready).toBe(true);
  },40_000);
  afterAll(async()=>{
    if(child && child.exitCode===null) {child.kill();await new Promise<void>(resolve=>child!.once('exit',()=>resolve()));}
    await vite?.close();
  });

  it('reaches the static health endpoint through the same-origin proxy',async()=>{
    const response=await fetch(origin+'/api/v1/transport/health?do_not_echo=private');
    expect(response.status).toBe(200);expect(await response.json()).toEqual({service:'jardim-de-papel-api',status:'ok'});
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('set-cookie')).toBeNull();
  });
  it('transfers multiple inert cookies and expiration without SDK cookies',async()=>{
    const response=await fetch(origin+'/api/v1/transport/cookies',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({ignored:'test data'})});
    expect(response.status).toBe(200);const cookies=response.headers.getSetCookie();expect(cookies).toHaveLength(2);
    for(const cookie of cookies) { expect(cookie).toContain('HttpOnly');expect(cookie).toContain('SameSite=lax');expect(cookie).toContain('Max-Age=60');expect(cookie).not.toContain('Domain='); }
    const expired=await fetch(origin+'/api/v1/transport/cookies',{method:'DELETE',headers:{Origin:origin}});
    expect(expired.status).toBe(200);expect(expired.headers.getSetCookie()).toHaveLength(2);
    expect(expired.headers.getSetCookie().every(value=>value.includes('Max-Age=0'))).toBe(true);
  });
  it('keeps Origin checks, CORS, authentication guards and error statuses intact',async()=>{
    expect((await fetch(origin+'/api/v1/transport/cookies',{method:'POST',headers:{Origin:'https://evil.test'}})).status).toBe(403);
    for(const path of ['/api/v1/admin/me','/api/v1/account/me'])expect((await fetch(origin+path)).status).toBe(401);
    const preflight=await fetch(origin+'/api/v1/account/me',{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'Authorization,Content-Type'}});
    expect(preflight.status).toBe(200);expect(preflight.headers.get('access-control-allow-origin')).toBe(origin);expect(preflight.headers.get('access-control-allow-credentials')).toBeNull();
    expect((await fetch(origin+'/api/v1/not-a-real-route')).status).toBe(404);
    expect((await fetch(origin+'/api/v1/transport/health',{method:'PATCH'})).status).toBe(405);
  });
  it('preserves SPA deep links and does not turn API failures into SPA HTML',async()=>{
    const spa=await fetch(origin+'/perfil');expect(spa.status).toBe(200);expect(spa.headers.get('content-type')).toContain('text/html');
    expect(await spa.text()).toContain('id="root"');
    const api=await fetch(origin+'/api/v1/not-a-real-route');expect(api.status).toBe(404);expect(api.headers.get('content-type')).toContain('application/json');
  });
});
