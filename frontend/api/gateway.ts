import { gatewayRequest, invalidGatewayResponse, proxyRequest } from '../transport/proxy';

/** Node.js Vercel Function using the documented Web Standard entry point. */
export default {
  async fetch(request: Request): Promise<Response> {
    const forwarded = gatewayRequest(request);
    if(!forwarded) return invalidGatewayResponse();
    return proxyRequest(forwarded,{upstream:process.env.JDP_PROXY_UPSTREAM});
  },
};
