import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_READER_SETTINGS } from '../reader/logic/readerCore';
import { preferencesFromReader, readerSettingsFromPreferences } from './types';
import { getReadingProfile, getReadingProfiles, parsePreferences, parseProfile } from './service';

const http=vi.hoisted(()=>({request:vi.fn()}));
vi.mock('../../lib/api/authenticatedClient',async original=>({...await original<typeof import('../../lib/api/authenticatedClient')>(),authenticatedRequest:http.request}));
const id='00000000-0000-4000-8000-000000000001';
const profile=()=>({id,display_name:'Leitor',profile_type:'child',avatar_key:'book',preferences:preferencesFromReader(DEFAULT_READER_SETTINGS),archived_at:null,created_at:'2026-11-01T12:00:00Z',updated_at:'2026-11-01T12:00:00Z'});
beforeEach(()=>vi.clearAllMocks());afterEach(()=>vi.unstubAllGlobals());
describe('contratos de perfis',()=>{
  it('adapta preferências sem tocar no armazenamento do leitor',()=>{
    const getter=vi.spyOn(Storage.prototype,'getItem'),setter=vi.spyOn(Storage.prototype,'setItem');
    expect(readerSettingsFromPreferences(preferencesFromReader(DEFAULT_READER_SETTINGS))).toEqual(DEFAULT_READER_SETTINGS);expect(getter).not.toHaveBeenCalled();expect(setter).not.toHaveBeenCalled();getter.mockRestore();setter.mockRestore();
  });
  it.each([{font_size:29},{font_size:13},{font_size:true},{line_height:NaN},{line_height:3},{theme:'random'},{random:true},{reduce_motion:'true'}])('recusa preferências inválidas %j',change=>{
    expect(()=>parsePreferences({...preferencesFromReader(DEFAULT_READER_SETTINGS),...change})).toThrow('perfil inválido');
  });
  it.each([{profile_type:'admin'},{avatar_key:'https://evil.test/photo'},{id:'invalid'},{display_name:''}])('rejeita contrato inválido sem confiar em dados locais %j',change=>{
    expect(()=>parseProfile({...profile(),...change})).toThrow();
  });
  it('consulta a API com o subject esperado e rejeita perfis arquivados na lista ativa',async()=>{
    http.request.mockResolvedValueOnce([profile()]).mockResolvedValueOnce([{...profile(),archived_at:'2026-11-01T12:00:00Z'}]);
    await expect(getReadingProfiles('parent')).resolves.toEqual([profile()]);expect(http.request).toHaveBeenCalledWith('/api/v1/reading-profiles',{signal:undefined},'parent');
    await expect(getReadingProfiles('parent')).rejects.toThrow();
  });
  it('valida o ID de resposta e nunca aceita uma seleção diferente',async()=>{
    http.request.mockResolvedValue({...profile(),id:'00000000-0000-4000-8000-000000000002'});
    await expect(getReadingProfile(id,'parent')).rejects.toThrow();
    await expect(getReadingProfile('../other','parent')).rejects.toThrow();expect(http.request).toHaveBeenCalledOnce();
  });
});
