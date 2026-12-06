/** B1 transport only. No sessions, identities or arbitrary proxy destinations. */
export type ProxyOptions = { upstream?: string; development?: boolean; timeoutMs?: number };
const MAX_BODY = 4 * 1024 * 1024;
const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
const REQUEST_HEADERS = ['accept','accept-language','content-type','authorization','origin','access-control-request-method','access-control-request-headers','range','if-range','if-none-match','if-modified-since','sec-fetch-site','sec-fetch-mode','x-csrf-token','x-reading-context','x-parental-authorization'];
const RESPONSE_HEADERS = ['content-type','content-language','content-range','accept-ranges','etag','last-modified','allow','retry-after','vary','access-control-allow-origin','access-control-allow-methods','access-control-allow-headers','access-control-allow-credentials'];
export const NO_STORE = { 'Cache-Control':'private, no-store', 'CDN-Cache-Control':'no-store', 'Vercel-CDN-Cache-Control':'no-store', Pragma:'no-cache', Expires:'0', 'X-Content-Type-Options':'nosniff' };
const DIAGNOSTIC_PATH = '/api/v1/transport/cookies';
const DIAGNOSTIC_COOKIES = new Set(['jdp-transport-a','jdp-transport-b']);

function error(status: number, code: string) {
  return Response.json({ detail: { code, message:'O transporte da API não está disponível para esta solicitação.' } }, { status, headers:NO_STORE });
}

function validPath(path: string): boolean {
  if (!path.startsWith('/api/v1/') || /%2f|%5c|%25/iu.test(path)) return false;
  try { return !decodeURIComponent(path).split('/').some(part=>part==='.' || part==='..' || part.includes('\\')); }
  catch { return false; }
}

async function boundedBody(body: ReadableStream<Uint8Array> | null, signal: AbortSignal): Promise<Uint8Array | undefined> {
  if (!body) return undefined;
  const reader = body.getReader(), chunks: Uint8Array[] = [];
  const cancel = () => { void reader.cancel().catch(()=>{}); };
  signal.addEventListener('abort',cancel,{once:true});
  let total = 0;
  try {
    while (true) {
      signal.throwIfAborted();
      const { done,value } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY) { await reader.cancel(); throw new RangeError('payload_limit'); }
      chunks.push(value);
    }
  } finally { signal.removeEventListener('abort',cancel); reader.releaseLock(); }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk,offset); offset+=chunk.byteLength; }
  return result;
}

/** Used by the Vercel gateway and the Vite middleware; same security policy. */
export async function proxyRequest(request: Request, options: ProxyOptions): Promise<Response> {
  const incoming = new URL(request.url);
  if (!validPath(incoming.pathname)) return error(404,'api_path_not_found');
  if (!METHODS.includes(request.method)) return new Response(null,{status:405,headers:{...NO_STORE,Allow:METHODS.join(', ')}});
  let upstream: URL;
  try {
    upstream = new URL(options.upstream ?? '');
    const local = options.development && upstream.protocol==='http:' && ['127.0.0.1','localhost','[::1]'].includes(upstream.hostname);
    if ((!local && upstream.protocol!=='https:') || upstream.username || upstream.password || upstream.search || upstream.hash || upstream.pathname!=='/' || upstream.origin===incoming.origin) throw new Error();
  } catch { return error(503,'api_upstream_not_configured'); }
  const target = new URL(incoming.pathname+incoming.search,upstream);
  const headers = new Headers();
  for (const name of REQUEST_HEADERS) { const value=request.headers.get(name); if(value!==null) headers.set(name,value); }
  // B1 never forwards SDK/application cookies. Only inert diagnostic cookies
  // may round-trip on their own isolated endpoint. B2 needs an explicit policy.
  if (incoming.pathname===DIAGNOSTIC_PATH) {
    const cookies = (request.headers.get('cookie') ?? '').split(';').map(value=>value.trim()).filter(value=>DIAGNOSTIC_COOKIES.has(value.split('=')[0]));
    if(cookies.length) headers.set('cookie',cookies.join('; '));
  }
  const controller = new AbortController();
  const abort = () => controller.abort();
  if(request.signal.aborted) abort(); else request.signal.addEventListener('abort',abort,{once:true});
  const timer = setTimeout(abort,options.timeoutMs ?? 30_000);
  try {
    const size = Number(request.headers.get('content-length'));
    if(Number.isFinite(size) && size>MAX_BODY) return error(413,'api_request_too_large');
    const body = ['GET','HEAD'].includes(request.method) ? undefined : await boundedBody(request.body,controller.signal);
    const response = await fetch(target,{method:request.method,headers,body,signal:controller.signal,redirect:'manual'});
    const returned = new Headers(NO_STORE);
    for(const name of RESPONSE_HEADERS) { const value=response.headers.get(name); if(value!==null) returned.set(name,value); }
    if(incoming.pathname===DIAGNOSTIC_PATH) {
      for(const cookie of response.headers.getSetCookie()) {
        if(DIAGNOSTIC_COOKIES.has(cookie.slice(0,cookie.indexOf('='))) && !/;\s*domain=/iu.test(cookie)) returned.append('Set-Cookie',cookie);
      }
    }
    // Never follow a redirect with Authorization/cookies to another origin.
    // Same-upstream API redirects remain same-origin in the browser.
    const location = response.headers.get('location');
    if(location) {
      const redirect = new URL(location,target);
      if(redirect.origin!==upstream.origin || !validPath(redirect.pathname)) { await response.body?.cancel(); return error(502,'api_redirect_rejected'); }
      returned.set('Location',redirect.pathname+redirect.search);
    }
    const responseBody = request.method==='HEAD' || [204,205,304].includes(response.status) ? null : await boundedBody(response.body,controller.signal);
    return new Response(responseBody,{status:response.status,headers:returned});
  } catch(cause) {
    if(cause instanceof RangeError) return error(413,'api_payload_too_large');
    return error(controller.signal.aborted ? 504 : 502,controller.signal.aborted ? 'api_transport_timeout' : 'api_transport_unavailable');
  } finally { clearTimeout(timer); request.signal.removeEventListener('abort',abort); }
}

/** Rewrites may expose the destination URL or retain the original URL. */
export function gatewayRequest(request: Request): Request | null {
  const url = new URL(request.url);
  const values = url.searchParams.getAll('__jdp_path');
  if(values.length>1) return null;
  if(url.pathname==='/api/gateway') {
    if(values.length!==1) return null;
    url.pathname='/api/v1/'+values[0];
  } else if(values.length && url.pathname!=='/api/v1/'+values[0]) return null;
  url.searchParams.delete('__jdp_path');
  if(!validPath(url.pathname)) return null;
  return new Request(url,request);
}

export function invalidGatewayResponse() { return error(404,'api_path_not_found'); }
