import { useEffect,useState } from 'react';
import { Mail } from 'lucide-react';
import { AuthField } from './FamilyAuthForm';
import { familyEmailIdentity,resendFamilyConfirmation } from './familyAuth';
import styles from './FamilyAuth.module.css';

export function ResendConfirmation({email:initialEmail=''}:{email?:string}){
  const[email,setEmail]=useState(initialEmail),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
  return <form className={styles.form} onSubmit={async event=>{event.preventDefault();if(busy)return;setBusy(true);setError('');setMessage('');try{await resendFamilyConfirmation(email);setMessage('Se a confirmação estiver pendente para este e-mail, você receberá um novo link. Use o e-mail mais recente.');}catch(reason){setError(reason instanceof Error?reason.message:'Não foi possível reenviar agora.');}finally{setBusy(false);}}}>
    {!initialEmail&&<AuthField label="E-mail para confirmação" type="email" value={email} onChange={setEmail} autoComplete="email" icon={Mail}/>}
    <button className={styles.secondary} disabled={busy}>{busy?'Enviando…':'Reenviar confirmação'}</button>{message&&<p role="status">{message}</p>}{error&&<p className={styles.error} role="alert">{error}</p>}
  </form>;
}
export function EmailConfirmationNotice({subject}:{subject:string}){
  const[state,setState]=useState<{subject:string;email:string;confirmed:boolean}|null>(null);const[failed,setFailed]=useState(false),[attempt,setAttempt]=useState(0);
  useEffect(()=>{let active=true;setState(null);setFailed(false);void familyEmailIdentity(subject).then(value=>{if(active)setState({subject,...value});}).catch(()=>{if(active)setFailed(true);});return()=>{active=false;};},[subject,attempt]);
  if(failed)return <div className={styles.notice}><p>Não foi possível verificar a confirmação do e-mail.</p><button className={styles.secondary} onClick={()=>setAttempt(v=>v+1)}>Verificar e-mail novamente</button></div>;
  if(!state||state.subject!==subject||state.confirmed)return null;
  return <aside className={styles.notice} aria-label="Confirmação de e-mail"><strong>Confirme seu e-mail</strong><p>Seu acesso continua disponível. Quando receber a mensagem, abra o link de confirmação.</p>{state.email&&<ResendConfirmation key={subject} email={state.email}/>}</aside>;
}
