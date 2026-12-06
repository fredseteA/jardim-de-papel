import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authenticatedRequest } from './authenticatedClient';
import { bootstrapAccount } from '../../features/auth/account';
const session = vi.hoisted(()=>({getSession:vi.fn()}));
vi.mock('../supabase',()=>({supabase:{auth:{getSession:session.getSession}}}));
beforeEach(()=>{vi.stubEnv('VITE_API_BASE_URL','https://api.example.test/');session.getSession.mockResolvedValue({data:{session:{access_token:'test-only-token'}},error:null});});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();vi.clearAllMocks();});
describe('HTTP privado compartilhado',()=>{
  it('não grava dados do formulário quando a identidade já mudou',async()=>{
    const fetcher=vi.fn();vi.stubGlobal('fetch',fetcher);session.getSession.mockResolvedValue({data:{session:{user:{id:'another'},access_token:'test-only'}},error:null});
    await expect(authenticatedRequest('/api/v1/account/me',{method:'PATCH'},'original')).rejects.toThrow('acesso mudou');expect(fetcher).not.toHaveBeenCalled();
  });
  it('distingue schema pendente de conta ausente sem expor detalhes internos',async()=>{
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response(JSON.stringify({detail:{code:'account_schema_not_ready',message:'private-query'}}),{status:503})));
    await expect(authenticatedRequest('/api/v1/account/me')).rejects.toMatchObject({status:503,code:'account_schema_not_ready',message:expect.stringContaining('atualização do serviço')});
  });
  it('usa token atual, preserva headers JSON e envia somente o nome no bootstrap',async()=>{
    const fetcher=vi.fn().mockResolvedValue(new Response(JSON.stringify({id:'a',display_name:'Maria José',role:'reader'})));vi.stubGlobal('fetch',fetcher);
    await bootstrapAccount(' Maria   José ');
    const[url,options]=fetcher.mock.calls[0];expect(url).toBe('https://api.example.test/api/v1/account/bootstrap');
    expect(options.headers.get('Authorization')).toBe('Bearer test-only-token');expect(options.headers.get('Content-Type')).toBe('application/json');expect(JSON.parse(options.body)).toEqual({display_name:'Maria José'});
  });
  it('não chama a API sem sessão e não mascara falhas do SDK como logout',async()=>{
    const fetcher=vi.fn();vi.stubGlobal('fetch',fetcher);session.getSession.mockResolvedValueOnce({data:{session:null},error:null});
    await expect(authenticatedRequest('/api/v1/account/me')).rejects.toMatchObject({status:401});
    session.getSession.mockResolvedValueOnce({data:{session:null},error:{status:503,name:'AuthRetryableFetchError'}});
    await expect(authenticatedRequest('/api/v1/account/me')).rejects.toMatchObject({status:undefined});expect(fetcher).not.toHaveBeenCalled();
  });
  it('preserva o código de conta ausente e valida nome sem chamada de rede',async()=>{
    const fetcher=vi.fn().mockResolvedValue(new Response(JSON.stringify({detail:{code:'account_not_provisioned'}}),{status:404}));vi.stubGlobal('fetch',fetcher);
    await expect(authenticatedRequest('/api/v1/account/me')).rejects.toMatchObject({status:404,code:'account_not_provisioned'});
    await expect(bootstrapAccount(' ')).rejects.toThrow('nome');expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
