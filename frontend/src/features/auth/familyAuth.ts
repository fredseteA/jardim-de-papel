import { supabase } from '../../lib/supabase';
import { FAMILY_CONFIRMATION_KEY, FAMILY_RECOVERY_KEY, recoverySubject } from './privateState';
import { normalizeAccountName } from './accountNames';

export function safeFamilyDestination(value: string | null | undefined) {
  return value && ['/', '/perfil', '/perfil/perfis', '/biblioteca', '/colecoes'].includes(value) ? value : '/perfil';
}
export function fullName(first: string, last: string) {
  if (!first.trim() || !last.trim()) throw new Error('Informe nome e sobrenome.');
  return normalizeAccountName(`${first} ${last}`);
}
export function validatePassword(password: string, confirmation: string) {
  if (password.length < 10 || !/[a-z]/u.test(password) || !/[A-Z]/u.test(password) || !/[0-9]/u.test(password)) throw new Error('Use pelo menos 10 caracteres, com maiúscula, minúscula e número.');
  if (password !== confirmation) throw new Error('As senhas precisam ser iguais.');
}
function client() { if (!supabase) throw new Error('A autenticação não está configurada.'); return supabase; }
async function authCall<T>(operation:()=>Promise<T>):Promise<T>{try{return await operation();}catch{throw new Error('Não foi possível conectar agora. Confira sua conexão e tente novamente.');}}
export async function signUpFamily(first: string, last: string, email: string, password: string, confirmation: string) {
  const name = fullName(first, last); validatePassword(password, confirmation);
  const redirect = new URL('/auth/callback', window.location.origin);
  const { data, error } = await authCall(()=>client().auth.signUp({ email: email.trim(), password, options: { data: { full_name: name }, emailRedirectTo: redirect.href } }));
  if (error) {
    if (['user_already_exists', 'email_exists'].includes(error.code ?? '')) return { confirmationRequired: true };
    throw new Error(error.status === 429 ? 'Aguarde um pouco antes de tentar novamente.' : 'Não foi possível criar a conta agora. Confira os dados e tente novamente.');
  }
  return { confirmationRequired: !data.session };
}
export async function signInFamily(email: string, password: string) {
  const { error } = await authCall(()=>client().auth.signInWithPassword({ email: email.trim(), password }));
  if (error) throw new Error(error.code === 'email_not_confirmed' ? 'Confirme seu e-mail antes de entrar.' : error.status === 400 || error.status === 401 ? 'E-mail ou senha inválidos.' : 'Não foi possível entrar agora. Confira sua conexão e tente novamente.');
}
export async function confirmedRegistrationName(expectedSubject?: string) {
  const { data, error } = await client().auth.getUser();
  if (error || !data.user || (expectedSubject && data.user.id !== expectedSubject)) throw new Error('Não foi possível confirmar sua identidade. Entre novamente ou tente mais tarde.');
  const name: unknown = data.user.user_metadata.full_name;
  if (typeof name !== 'string') return null;
  try { return normalizeAccountName(name); } catch { return null; }
}
const invalidLink = 'Este link não pôde ser usado. Ele pode ter expirado ou já ter sido aberto. Entre na sua conta ou solicite um novo e-mail.';
const recoveryKey = FAMILY_RECOVERY_KEY;
const confirmationKey = FAMILY_CONFIRMATION_KEY;
/** URL processing is explicit because the shared client disables automatic callbacks. */
export async function completeFamilyCallback(kind: 'signup' | 'recovery') {
  const sdk = client(); const url = new URL(window.location.href); const hash = new URLSearchParams(url.hash.slice(1));
  const next = safeFamilyDestination(url.searchParams.get('next'));
  try {
    if (url.searchParams.has('error') || hash.has('error')) throw new Error(invalidLink);
    const code = url.searchParams.get('code'), tokenHash = url.searchParams.get('token_hash');
    const fresh = !!(code || tokenHash || hash.get('access_token'));
    if (code) {
      let recovered = false;
      const { data: listener } = sdk.auth.onAuthStateChange(event => { if (event === 'PASSWORD_RECOVERY') recovered = true; });
      try {
        const { data, error } = await sdk.auth.exchangeCodeForSession(code);
        if (error || !data.session || (kind === 'recovery' ? !recovered : recovered)) throw new Error(invalidLink);
      } finally { listener.subscription.unsubscribe(); }
    } else if (tokenHash && url.searchParams.get('type') === kind) {
      const { data, error } = await sdk.auth.verifyOtp({ token_hash: tokenHash, type: kind });
      if (error || !data.session) throw new Error(invalidLink);
    } else if (hash.get('type') === kind && hash.get('access_token') && hash.get('refresh_token')) {
      const { error } = await sdk.auth.setSession({ access_token: hash.get('access_token')!, refresh_token: hash.get('refresh_token')! });
      if (error) throw new Error(invalidLink);
    } else if (kind === 'recovery' ? !recoverySubject() : !sessionStorage.getItem(confirmationKey)) throw new Error(invalidLink);
    const { data, error } = await sdk.auth.getUser();
    if (error || !data.user || (kind === 'signup' && !data.user.email_confirmed_at)) throw new Error(invalidLink);
    if(kind==='signup'){
      if(!code&&!tokenHash&&!hash.get('access_token')){
        const saved:unknown=JSON.parse(sessionStorage.getItem(confirmationKey)??'null');
        if(!saved||typeof saved!=='object'||!('subject' in saved)||saved.subject!==data.user.id||!('until' in saved)||typeof saved.until!=='number'||saved.until<Date.now())throw new Error(invalidLink);
      }
      sessionStorage.setItem(confirmationKey,JSON.stringify({subject:data.user.id,until:Date.now()+15*60_000}));
    }
    if (kind === 'recovery') {
      if (!fresh && recoverySubject() !== data.user.id) throw new Error(invalidLink);
      if (fresh) sessionStorage.setItem(recoveryKey, JSON.stringify({subject:data.user.id,until:Date.now()+15*60_000}));
    }
    return next;
  } catch {
    try { sessionStorage.removeItem(kind === 'recovery' ? recoveryKey : confirmationKey); } catch { /* Restricted browser storage. */ }
    throw new Error(invalidLink);
  }
  finally { window.history.replaceState({}, document.title, kind === 'signup' ? `/auth/callback?next=${encodeURIComponent(next)}` : '/redefinir-senha'); }
}
export async function resendFamilyConfirmation(email:string){
  const {error}=await authCall(()=>client().auth.resend({type:'signup',email:email.trim(),options:{emailRedirectTo:new URL('/auth/callback',window.location.origin).href}}));
  if(error)throw new Error(error.status===429?'Aguarde um pouco antes de reenviar.':'Não foi possível reenviar agora. Tente novamente mais tarde.');
}
export async function familyEmailIdentity(subject:string){
  const {data,error}=await authCall(()=>client().auth.getUser());
  if(error||!data.user||data.user.id!==subject)throw new Error('Não foi possível verificar o e-mail deste acesso.');
  return {email:data.user.email??'',confirmed:!!data.user.email_confirmed_at,...(typeof data.user.created_at==='string'?{createdAt:data.user.created_at}:{})};
}
export async function requestFamilyRecovery(email: string) {
  const { error } = await authCall(()=>client().auth.resetPasswordForEmail(email.trim(), { redirectTo: new URL('/redefinir-senha', window.location.origin).href }));
  if (error) throw new Error('Não foi possível enviar a recuperação agora. Tente novamente mais tarde.');
}
export async function resetFamilyPassword(password: string, confirmation: string) {
  validatePassword(password, confirmation);
  const sdk = client(); const { data, error } = await authCall(()=>sdk.auth.getUser());
  if (error || !data.user || recoverySubject() !== data.user.id) throw new Error(invalidLink);
  const result = await authCall(()=>sdk.auth.updateUser({ password }));
  if (result.error) throw new Error('Não foi possível atualizar a senha. Solicite outro link e tente novamente.');
  sessionStorage.removeItem(recoveryKey);
  let signedOut;
  try { signedOut = await sdk.auth.signOut({ scope: 'local' }); }
  catch { throw new Error('Senha alterada. Não foi possível encerrar a sessão; tente sair da conta antes de entrar novamente.'); }
  if (signedOut.error) throw new Error('Senha alterada. Não foi possível encerrar a sessão; tente sair da conta antes de entrar novamente.');
}
