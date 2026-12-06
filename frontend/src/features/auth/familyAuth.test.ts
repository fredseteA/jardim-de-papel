import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { completeFamilyCallback, confirmedRegistrationName, familyEmailIdentity, resendFamilyConfirmation, fullName, requestFamilyRecovery, resetFamilyPassword, safeFamilyDestination, signInFamily, signUpFamily } from './familyAuth';
const auth=vi.hoisted(()=>({onAuthStateChange:vi.fn(),resend:vi.fn(),signUp:vi.fn(),signInWithPassword:vi.fn(),getUser:vi.fn(),exchangeCodeForSession:vi.fn(),setSession:vi.fn(),verifyOtp:vi.fn(),resetPasswordForEmail:vi.fn(),updateUser:vi.fn(),signOut:vi.fn()}));
vi.mock('../../lib/supabase',()=>({supabase:{auth}}));
beforeEach(()=>{vi.resetAllMocks();sessionStorage.clear();window.history.replaceState({},'','/auth/callback');auth.getUser.mockResolvedValue({data:{user:{id:'parent',email_confirmed_at:'2026-01-01',user_metadata:{full_name:'Maria José'}}},error:null});auth.signOut.mockResolvedValue({error:null});auth.onAuthStateChange.mockReturnValue({data:{subscription:{unsubscribe:vi.fn()}}});});
afterEach(()=>{vi.restoreAllMocks();});
describe('cadastro e callback familiares',()=>{
  it('recusa código PKCE de login comum no fluxo de recuperação',async()=>{
    window.history.replaceState({},'','/redefinir-senha?code=ordinary-login');auth.exchangeCodeForSession.mockResolvedValue({data:{session:{}},error:null});
    await expect(completeFamilyCallback('recovery')).rejects.toThrow('link não pôde');expect(sessionStorage.length).toBe(0);expect(location.search).toBe('');
  });
  it('aceita PKCE de recuperação apenas com o evento confirmado pelo SDK e limpa a assinatura',async()=>{
    const unsubscribe=vi.fn();let listener!:(event:string)=>void;
    auth.onAuthStateChange.mockImplementation(cb=>{listener=cb;return {data:{subscription:{unsubscribe}}};});
    auth.exchangeCodeForSession.mockImplementation(async()=>{listener('PASSWORD_RECOVERY');return {data:{session:{}},error:null};});
    window.history.replaceState({},'','/redefinir-senha?code=recovery-code');await completeFamilyCallback('recovery');
    expect(unsubscribe).toHaveBeenCalledOnce();expect(location.search).toBe('');
    expect(JSON.parse(sessionStorage.getItem('jardim-de-papel:family-recovery-subject')!)).toEqual({subject:'parent',until:expect.any(Number)});
  });
  it('continuação da recuperação expira e recarregar não estende sua validade',async()=>{
    const now=Date.now();const until=now+10000;sessionStorage.setItem('jardim-de-papel:family-recovery-subject',JSON.stringify({subject:'parent',until}));
    window.history.replaceState({},'','/redefinir-senha');await completeFamilyCallback('recovery');
    expect(JSON.parse(sessionStorage.getItem('jardim-de-papel:family-recovery-subject')!).until).toBe(until);
    vi.spyOn(Date,'now').mockReturnValue(until+1);
    await expect(resetFamilyPassword('UmaSenha123','UmaSenha123')).rejects.toThrow('link não pôde');expect(auth.updateUser).not.toHaveBeenCalled();
  });
  it('link inválido invalida o comprovante anterior de recuperação',async()=>{
    sessionStorage.setItem('jardim-de-papel:family-recovery-subject',JSON.stringify({subject:'parent',until:Date.now()+10000}));
    window.history.replaceState({},'','/redefinir-senha#error=expired&error_description=private-secret');
    await expect(completeFamilyCallback('recovery')).rejects.toThrow('link não pôde');expect(location.hash).toBe('');expect(sessionStorage.length).toBe(0);
    await expect(completeFamilyCallback('recovery')).rejects.toThrow('link não pôde');
  });
  it('não muda senha de outra identidade nem expõe falhas brutas de rede',async()=>{
    sessionStorage.setItem('jardim-de-papel:family-recovery-subject',JSON.stringify({subject:'other',until:Date.now()+10000}));
    await expect(resetFamilyPassword('UmaSenha123','UmaSenha123')).rejects.toThrow('link não pôde');expect(auth.updateUser).not.toHaveBeenCalled();
    sessionStorage.setItem('jardim-de-papel:family-recovery-subject',JSON.stringify({subject:'parent',until:Date.now()+10000}));
    auth.updateUser.mockRejectedValue(new Error('private-token'));await expect(resetFamilyPassword('UmaSenha123','UmaSenha123')).rejects.toThrow('Confira sua conexão');
  });
  it('não afirma que encerrou a sessão quando a senha mudou mas o logout falhou',async()=>{
    sessionStorage.setItem('jardim-de-papel:family-recovery-subject',JSON.stringify({subject:'parent',until:Date.now()+10000}));auth.updateUser.mockResolvedValue({error:null});auth.signOut.mockRejectedValue(new Error('private-token'));
    await expect(resetFamilyPassword('UmaSenha123','UmaSenha123')).rejects.toThrow('Senha alterada. Não foi possível encerrar');expect(sessionStorage.length).toBe(0);
  });
  it('aceita cadastro com sessão imediata quando a política remota permitir',async()=>{
    auth.signUp.mockResolvedValue({data:{session:{user:{id:'parent'}}},error:null});
    expect(await signUpFamily('Maria','José','maria@example.test','UmaSenha123','UmaSenha123')).toEqual({confirmationRequired:false});
  });
  it('recupera nome da identidade atual sem exigir nova digitação ou confirmação adicional',async()=>{
    auth.getUser.mockResolvedValue({data:{user:{id:'parent',email_confirmed_at:null,user_metadata:{full_name:'Maria José'}}},error:null});
    expect(await confirmedRegistrationName('parent')).toBe('Maria José');
    await expect(confirmedRegistrationName('other')).rejects.toThrow('identidade');
  });
  it('retoma callback limpo após recarregar, mas não aceita recibo de outra conta ou expirado',async()=>{
    window.history.replaceState({},'','/auth/callback?code=valid');auth.exchangeCodeForSession.mockResolvedValue({data:{session:{}},error:null});
    await completeFamilyCallback('signup');await completeFamilyCallback('signup');expect(auth.exchangeCodeForSession).toHaveBeenCalledOnce();
    sessionStorage.setItem('jardim-de-papel:family-confirmation-receipt',JSON.stringify({subject:'other',until:Date.now()+10000}));
    await expect(completeFamilyCallback('signup')).rejects.toThrow('link não pôde');
    sessionStorage.setItem('jardim-de-papel:family-confirmation-receipt',JSON.stringify({subject:'parent',until:Date.now()-1}));
    await expect(completeFamilyCallback('signup')).rejects.toThrow('link não pôde');
  });
  it('erro de um novo link não é aceito por existir recibo anterior',async()=>{
    sessionStorage.setItem('jardim-de-papel:family-confirmation-receipt',JSON.stringify({subject:'parent',until:Date.now()+10000}));
    window.history.replaceState({},'','/auth/callback#error=access_denied&error_description=private-token');
    await expect(completeFamilyCallback('signup')).rejects.toThrow('link não pôde');expect(location.hash).toBe('');
  });
  it('reenvia confirmação ao callback canônico e trata limite sem enumerar contas',async()=>{
    auth.resend.mockResolvedValueOnce({error:null}).mockResolvedValueOnce({error:{status:429}});
    await resendFamilyConfirmation(' maria@example.test ');
    expect(auth.resend).toHaveBeenCalledWith({type:'signup',email:'maria@example.test',options:{emailRedirectTo:`${location.origin}/auth/callback`}});
    await expect(resendFamilyConfirmation('maria@example.test')).rejects.toThrow('Aguarde');
  });
  it('usa apenas evidência atual do provedor para a confirmação de e-mail',async()=>{
    auth.getUser.mockResolvedValueOnce({data:{user:{id:'parent',email:'maria@example.test',email_confirmed_at:null}},error:null});
    expect(await familyEmailIdentity('parent')).toEqual({email:'maria@example.test',confirmed:false});
    await expect(familyEmailIdentity('other')).rejects.toThrow('verificar');
  });
  it('envia somente dados públicos de cadastro e redirect seguro',async()=>{
    auth.signUp.mockResolvedValue({data:{session:null},error:null});
    expect(await signUpFamily('Maria','José',' maria@example.test ','UmaSenha123','UmaSenha123')).toEqual({confirmationRequired:true});
    expect(auth.signUp).toHaveBeenCalledWith({email:'maria@example.test',password:'UmaSenha123',options:{data:{full_name:'Maria José'},emailRedirectTo:`${location.origin}/auth/callback`}});
  });
  it('recusa campos inválidos e confirmação diferente sem chamar Auth',async()=>{
    await expect(signUpFamily('Maria','','x@test.test','UmaSenha123','UmaSenha123')).rejects.toThrow('sobrenome');
    await expect(signUpFamily('Maria','Silva','x@test.test','UmaSenha123','outra')).rejects.toThrow('iguais');
    await expect(signUpFamily('Maria','Silva','x@test.test','curta','curta')).rejects.toThrow('10 caracteres');expect(auth.signUp).not.toHaveBeenCalled();
    expect(()=>fullName('X'.repeat(80),'Silva')).toThrow('80 caracteres');
  });
  it('trata e-mail existente sem enumerar contas nem substituir sua senha',async()=>{
    auth.signUp.mockResolvedValue({data:{},error:{code:'user_already_exists'}});
    expect(await signUpFamily('Maria','Silva','x@test.test','UmaSenha123','UmaSenha123')).toEqual({confirmationRequired:true});expect(auth.updateUser).not.toHaveBeenCalled();
  });
  it('aceita login e traduz credencial incorreta e indisponibilidade',async()=>{
    auth.signInWithPassword.mockResolvedValueOnce({error:null}).mockResolvedValueOnce({error:{status:400}}).mockResolvedValueOnce({error:{status:503}});
    await signInFamily(' maria@example.test ','senha');expect(auth.signInWithPassword).toHaveBeenCalledWith({email:'maria@example.test',password:'senha'});
    await expect(signInFamily('a','b')).rejects.toThrow('inválidos');await expect(signInFamily('a','b')).rejects.toThrow('conexão');
  });
  it('traduz falha de rede sem expor erro bruto ou segredos',async()=>{
    auth.signInWithPassword.mockRejectedValue(new TypeError('private-details'));
    await expect(signInFamily('maria@example.test','senha')).rejects.toThrow('Confira sua conexão');
    auth.signUp.mockRejectedValue(new TypeError('private-details'));
    await expect(signUpFamily('Maria','Silva','maria@example.test','UmaSenha123','UmaSenha123')).rejects.toThrow('Confira sua conexão');
  });
  it('permite apenas destinos existentes públicos sem loops nem open redirect',()=>{
    for(const next of ['https://evil.test','//evil.test','/admin','/login','/cadastro','/perfil?next=evil','/\\evil'])expect(safeFamilyDestination(next)).toBe('/perfil');
    expect(safeFamilyDestination('/biblioteca')).toBe('/biblioteca');
  });
  it('conclui PKCE e remove o código do histórico',async()=>{
    window.history.replaceState({},'','/auth/callback?code=one-time&next=%2Fbiblioteca');auth.exchangeCodeForSession.mockResolvedValue({data:{session:{user:{id:'parent'}}},error:null});
    expect(await completeFamilyCallback('signup')).toBe('/biblioteca');expect(auth.exchangeCodeForSession).toHaveBeenCalledOnce();expect(location.search).not.toContain('code=');expect(await confirmedRegistrationName()).toBe('Maria José');
  });
  it('conclui callback implícito de signup e limpa tokens da URL',async()=>{
    window.history.replaceState({},'','/auth/callback#type=signup&access_token=test&refresh_token=test-refresh');auth.setSession.mockResolvedValue({error:null});
    await completeFamilyCallback('signup');expect(auth.setSession).toHaveBeenCalledWith({access_token:'test',refresh_token:'test-refresh'});expect(location.hash).toBe('');
  });
  it('recusa acesso direto, link expirado e usuário não confirmado',async()=>{
    await expect(completeFamilyCallback('signup')).rejects.toThrow('link não pôde');
    window.history.replaceState({},'','/auth/callback?error=expired');await expect(completeFamilyCallback('signup')).rejects.toThrow('link não pôde');
    window.history.replaceState({},'','/auth/callback?code=expired');auth.exchangeCodeForSession.mockResolvedValue({data:{},error:new Error()});await expect(completeFamilyCallback('signup')).rejects.toThrow('link não pôde');
    window.history.replaceState({},'','/auth/callback?code=valid');auth.exchangeCodeForSession.mockResolvedValue({data:{session:{}},error:null});auth.getUser.mockResolvedValue({data:{user:{id:'x'}},error:null});await expect(completeFamilyCallback('signup')).rejects.toThrow('link não pôde');
  });
  it('não inventa nome quando a identidade não tem metadado',async()=>{
    auth.getUser.mockResolvedValue({data:{user:{id:'parent',email_confirmed_at:'date',user_metadata:{}}},error:null});expect(await confirmedRegistrationName()).toBeNull();
  });
  it('recupera senha com prova e encerra sessão, sem aceitar acesso direto',async()=>{
    auth.resetPasswordForEmail.mockResolvedValue({error:null});await requestFamilyRecovery('maria@example.test');expect(auth.resetPasswordForEmail).toHaveBeenCalledWith('maria@example.test',{redirectTo:expect.stringContaining('/redefinir-senha')});
    await expect(resetFamilyPassword('UmaSenha123','UmaSenha123')).rejects.toThrow('link não pôde');expect(auth.updateUser).not.toHaveBeenCalled();
    window.history.replaceState({},'','/redefinir-senha#type=recovery&access_token=test&refresh_token=test');auth.setSession.mockResolvedValue({error:null});auth.updateUser.mockResolvedValue({error:null});
    await completeFamilyCallback('recovery');await resetFamilyPassword('UmaSenha123','UmaSenha123');expect(auth.signOut).toHaveBeenCalledWith({scope:'local'});expect(sessionStorage.length).toBe(0);
  });
});
