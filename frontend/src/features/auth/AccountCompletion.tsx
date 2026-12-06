import { useEffect, useRef, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { UserRound } from 'lucide-react';
import { useAuth } from './AuthContext';
import { confirmedRegistrationName, safeFamilyDestination } from './familyAuth';
import { AuthField } from './FamilyAuthForm';
import styles from './FamilyAuth.module.css';

/** Identity metadata is server-verified, but does not grant permissions.
 * It survives email flows in Supabase, not a device-global name store. */
export function AccountCompletion({next='/perfil'}:{next?:string}){
  const auth=useAuth(); const subject=auth.session?.user.id;
  const[name,setName]=useState(''),[nameState,setNameState]=useState<'loading'|'ready'|'missing'|'error'>('loading');
  const[retryName,setRetryName]=useState(0),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const attempted=useRef<string|null>(null);const bootstrap=useRef(auth.bootstrap);bootstrap.current=auth.bootstrap;
  useEffect(()=>{
    let active=true;setName('');setError('');setNameState('loading');
    if(!subject)return;
    void confirmedRegistrationName(subject).then(value=>{if(active){setName(value??'');setNameState(value?'ready':'missing');}}).catch(()=>{if(active)setNameState('error');});
    return()=>{active=false;};
  },[subject,retryName]);
  useEffect(()=>{
    if(!subject||auth.accountStatus!=='not-provisioned'||nameState!=='ready'||!name||attempted.current===subject)return;
    attempted.current=subject;void bootstrap.current(name).catch(()=>{});
  },[subject,auth.accountStatus,nameState,name]);
  if(auth.accountStatus==='ready'&&auth.account)return <Navigate to={safeFamilyDestination(next)} replace/>;
  if(auth.status==='loading'||auth.accountStatus==='loading'||busy)return <p role="status">Preparando sua conta…</p>;
  if(!auth.session)return <div className={styles.notice}><p>Entre para continuar.</p><Link to="/login">Ir para o login</Link></div>;
  return <div className={styles.notice}><h2>Complete seu cadastro</h2><p>Você já pode explorar as histórias. Recomendamos concluir a preparação da sua conta aqui no Perfil, sem refazer o cadastro.</p>
    {auth.error&&<p className={styles.error} role="alert">{auth.error}</p>}{error&&<p className={styles.error} role="alert">{error}</p>}
    {nameState==='loading'?<p role="status">Buscando os dados do seu cadastro…</p>:nameState==='error'?<><p role="alert">Não foi possível recuperar os dados do seu cadastro agora.</p><button type="button" className={styles.secondary} onClick={()=>setRetryName(v=>v+1)}>Buscar meus dados novamente</button></>:<form className={styles.form} onSubmit={async event=>{event.preventDefault();if(busy)return;setError('');setBusy(true);try{await auth.bootstrap(name);}catch(reason){setError(reason instanceof Error?reason.message:'Não foi possível concluir sua conta.');}finally{setBusy(false);}}}>
      {nameState==='ready'?<p>Responsável: <strong>{name}</strong></p>:<AuthField label="Nome completo do responsável" value={name} onChange={setName} autoComplete="name" icon={UserRound} maxLength={80}/>}
      <button className={styles.primary} disabled={busy}>{nameState==='ready'?'Tentar concluir novamente':'Concluir cadastro'}</button>
    </form>}
    <button type="button" className={styles.secondary} onClick={()=>void auth.retry()}>Verificar conta novamente</button><Link to="/biblioteca">Continuar na biblioteca</Link>
  </div>;
}
