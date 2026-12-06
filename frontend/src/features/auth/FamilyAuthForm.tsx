import { useId, useState, type ReactNode, type ComponentType } from 'react';
import { Eye, EyeOff, LockKeyhole } from 'lucide-react';
import { HomeHeader } from '../discovery/HomeHeader';
import styles from './FamilyAuth.module.css';

export function FamilyAuthLayout({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return <div className={styles.page}><div className={styles.header}><HomeHeader /></div><section className={styles.panel} aria-label={title}><h1>{title}</h1><p className={styles.intro}>{description}</p>{children}</section></div>;
}
export function AuthField({ label, value, onChange, type='text', autoComplete, icon: Icon, maxLength, error }: { label:string; value:string; onChange:(value:string)=>void; type?:string; autoComplete?:string; icon?:ComponentType<{size?:number;'aria-hidden'?:boolean}>; maxLength?:number; error?:string }) {
  const id=useId();const [visible,setVisible]=useState(false);const password=type==='password';const Graphic=Icon??LockKeyhole;
  return <div className={styles.field}><label htmlFor={id}>{label}</label><div className={styles.input}><Graphic size={20} aria-hidden /><input id={id} required aria-invalid={!!error} aria-describedby={error?`${id}-error`:undefined} type={password&&visible?'text':type} value={value} onChange={event=>onChange(event.target.value)} autoComplete={autoComplete} maxLength={maxLength} autoCapitalize={type==='email'?'none':undefined} spellCheck={type==='email'?false:undefined}/>{password&&<button type="button" aria-label={`${visible?'Ocultar':'Mostrar'} ${label.toLowerCase()}`} aria-pressed={visible} onClick={()=>setVisible(v=>!v)}>{visible?<EyeOff size={20}/>:<Eye size={20}/>}</button>}</div>{error&&<p id={`${id}-error`} className={styles.error} role="alert">{error}</p>}</div>;
}
