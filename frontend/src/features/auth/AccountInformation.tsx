import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowLeft, Mail, Pencil, Save, UserRound } from 'lucide-react';
import { useAuth } from './AuthContext';
import { AccountCompletion } from './AccountCompletion';
import { AuthField } from './FamilyAuthForm';
import { useAccountIdentity } from './useAccountIdentity';
import { normalizeAccountName } from './accountNames';
import { AccountDiscardGuard, DiscardNotice } from './AccountDiscardGuard';
import { ProfileFrame } from '../profile/ProfileFrame';
import styles from './AccountInformation.module.css';

function PersonalInformation() {
  const auth = useAuth();
  const subject = auth.session?.user.id;
  const { identity, failed, retry } = useAccountIdentity(subject);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(''), [original, setOriginal] = useState('');
  const [busy, setBusy] = useState(false), [discard, setDiscard] = useState(false);
  const [error, setError] = useState(''), [nameError, setNameError] = useState('');
  const [message, setMessage] = useState('');
  const dirty = editing && name !== original;
  function startEditing() { const value = auth.account?.display_name ?? ''; setName(value); setOriginal(value); setNameError(''); setEditing(true); setError(''); setMessage(''); }
  function cancel() { setEditing(false); setDiscard(false); setError(''); setNameError(''); }
  async function save(event: FormEvent) {
    event.preventDefault(); if (busy) return;
    setNameError(''); setError(''); setMessage('');
    let value: string;
    try { value = normalizeAccountName(name); } catch (reason) { setNameError(reason instanceof Error ? reason.message : 'Confira o nome informado.'); return; }
    if (value === original.trim().replace(/\s+/gu, ' ')) { setEditing(false); setMessage('Nenhuma alteração para salvar.'); return; }
    setBusy(true);
    try { await auth.updateDisplayName(value); setEditing(false); setMessage('Informações da conta salvas com sucesso.'); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Não foi possível salvar. Tente novamente.'); }
    finally { setBusy(false); }
  }
  if (auth.status === 'loading' || (auth.accountStatus === 'loading' && !auth.account)) return <p role="status">Preparando sua conta…</p>;
  if (!auth.session) return <div className={styles.panel}><h2>Entre para ver suas informações</h2><p>Os dados da conta ficam disponíveis após o login.</p><Link className={styles.primary} to="/login?next=%2Fperfil">Entrar</Link></div>;
  if (!auth.account) return <AccountCompletion next="/perfil" />;
  const created = identity?.createdAt && Number.isFinite(Date.parse(identity.createdAt)) ? new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(identity.createdAt)) : null;
  return <><AccountDiscardGuard dirty={dirty} busy={busy} />
    <section className={styles.panel} aria-labelledby="personal-heading"><div className={styles.identity}><span className={styles.avatar}><UserRound size={34} aria-hidden="true" /></span><div><span>Conta do responsável</span><h2 id="personal-heading">{auth.account.display_name || 'Seu cadastro'}</h2></div></div>
      {editing ? <form onSubmit={event => void save(event)} aria-busy={busy} noValidate><fieldset disabled={busy}>
        <AuthField label="Nome completo" value={name} onChange={setName} autoComplete="name" icon={UserRound} maxLength={80} error={nameError || undefined} />
        <p className={styles.hint}>Até 80 caracteres. Seu nome será mantido completo, incluindo nomes e sobrenomes compostos.</p><div className={styles.actions}><button className={styles.primary} type="submit"><Save size={17} aria-hidden="true" />{busy ? 'Salvando…' : 'Salvar alterações'}</button><button type="button" onClick={() => dirty ? setDiscard(true) : cancel()}>Cancelar</button></div></fieldset></form> : <><dl className={styles.dataGrid}><div><dt>Nome completo</dt><dd>{auth.account.display_name || 'Não informado'}</dd></div>{created && <div><dt>Conta criada em</dt><dd>{created}</dd></div>}</dl><button className={styles.primary} type="button" onClick={startEditing}><Pencil size={17} aria-hidden="true" />Editar informações</button></>}
      {error && <p className={styles.error} role="alert">{error}</p>}{message && <p className={styles.success} role="status">{message}</p>}
      {auth.error && <p className={styles.error} role="alert">{auth.error}{editing && ' Seu texto em edição foi mantido.'}<button type="button" disabled={busy} onClick={() => void auth.retry()}>Atualizar dados da conta</button></p>}
    </section>
    <section className={styles.panel} id="email" aria-labelledby="email-heading"><div className={styles.emailHeading}><Mail size={21} aria-hidden="true" /><h2 id="email-heading">E-mail de acesso</h2></div>{failed ? <><p role="alert">Não foi possível carregar seu e-mail agora.</p><button onClick={retry}>Tentar novamente</button></> : !identity ? <p role="status">Carregando e-mail…</p> : <p className={styles.emailAddress}>{identity.email || 'Não informado'}</p>}<p className={styles.hint}>O e-mail permanece somente leitura. A confirmação por e-mail não é exigida para usar o Jardim de Papel.</p><Link className={styles.password} to="/esqueci-senha">Redefinir minha senha</Link></section>
    {discard && <DiscardNotice onStay={() => setDiscard(false)} onDiscard={cancel} />}
  </>;
}
export function AccountInformation() {
  const auth = useAuth();
  const { hash } = useLocation();
  useEffect(() => { if (hash === '#email' && auth.account) document.getElementById('email')?.scrollIntoView?.({ block: 'start' }); }, [hash, auth.account]);
  return <ProfileFrame><header className={styles.header}><Link className={styles.back} to="/perfil"><ArrowLeft size={18} aria-hidden="true" />Voltar ao Perfil</Link><h1>Informações pessoais</h1><p>Um espaço para cuidar dos seus dados de conta.</p></header><div className={styles.content}><PersonalInformation key={auth.session?.user.id ?? 'visitor'} /></div></ProfileFrame>;
}
