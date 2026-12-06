import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Archive, ArrowLeft, BookOpenCheck, Pencil, Plus, RotateCcw, UsersRound } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { AccountCompletion } from '../auth/AccountCompletion';
import { ProfileFrame } from '../profile/ProfileFrame';
import { AuthenticatedApiError } from '../../lib/api/authenticatedClient';
import { useReadingProfile } from './ReadingProfileContext';
import { useGuardianGate } from './useGuardianGate';
import { parentalErrorMessage } from './parental';
import { ProfileAvatar } from './ProfileAvatar';
import {
  archiveReadingProfile, createReadingProfile, getArchivedReadingProfiles, getProfileAvatars, normalizeProfileName,
  restoreReadingProfile, updateReadingProfile, type ProfileDraft,
} from './service';
import { DEFAULT_PROFILE_AVATAR, type ProfileAvatar as Avatar, type ReadingProfile } from './types';
import styles from './FamilyProfiles.module.css';

const TYPE_LABEL = { adult: 'Adulto', child: 'Criança' } as const;

function failureMessage(error: unknown): string {
  if (!(error instanceof AuthenticatedApiError)) return error instanceof Error ? error.message : 'Não foi possível concluir. Tente novamente.';
  if (error.code?.startsWith('parental_') || error.status === 401) return parentalErrorMessage(error);
  if (error.code === 'reading_profile_conflict') return 'Já existe um perfil adulto ativo. Arquive-o antes de criar ou restaurar outro.';
  if (error.status === 404) return 'Este perfil não está mais disponível. A lista foi atualizada.';
  if (error.status === 422) return 'Confira os dados informados e tente novamente.';
  return 'Não foi possível concluir agora. Confira a conexão e tente novamente.';
}

type FormProps = {
  avatars: readonly Avatar[];
  profile?: ReadingProfile;
  busy: boolean;
  onSubmit: (draft: ProfileDraft) => void;
  onCancel: () => void;
};

function ProfileForm({ avatars, profile, busy, onSubmit, onCancel }: FormProps) {
  const nameId = useId(), nameErrorId = useId(), titleId = useId();
  const field = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(profile?.display_name ?? '');
  const [type, setType] = useState<ProfileDraft['profile_type']>(profile?.profile_type ?? 'child');
  const [avatar, setAvatar] = useState(profile?.avatar_key ?? DEFAULT_PROFILE_AVATAR);
  const [nameError, setNameError] = useState('');
  useEffect(() => { field.current?.focus(); }, []);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    try { onSubmit({ display_name: normalizeProfileName(name), profile_type: type, avatar_key: avatar }); setNameError(''); }
    catch (reason) { setNameError(reason instanceof Error ? reason.message : 'Confira o nome.'); field.current?.focus(); }
  };
  return <section className={styles.panel} aria-labelledby={titleId}>
    <h2 id={titleId}>{profile ? `Editar ${profile.display_name}` : 'Novo perfil'}</h2>
    <form onSubmit={submit} noValidate aria-busy={busy}><fieldset className={styles.fields} disabled={busy}>
      <div className={styles.field}>
        <label htmlFor={nameId}>Nome do leitor</label>
        <input ref={field} id={nameId} value={name} maxLength={80} autoComplete="off" onChange={event => setName(event.target.value)}
          aria-invalid={nameError ? true : undefined} aria-describedby={nameError ? nameErrorId : undefined} />
        {nameError && <p id={nameErrorId} className={styles.fieldError}>{nameError}</p>}
      </div>
      {!profile && <fieldset className={styles.choice}>
        <legend>Quem vai ler</legend>
        {(['child', 'adult'] as const).map(value => <label key={value} className={styles.option}>
          <input type="radio" name="profile-type" value={value} checked={type === value} onChange={() => setType(value)} />{TYPE_LABEL[value]}
        </label>)}
        <p className={styles.hint}>Cada conta pode ter um perfil adulto ativo. O tipo não muda depois.</p>
      </fieldset>}
      <fieldset className={styles.choice}>
        <legend>Avatar</legend>
        <div className={styles.avatarGrid}>
          {avatars.map(item => <label key={item.key} className={styles.avatarOption}>
            <input type="radio" name="profile-avatar" value={item.key} checked={avatar === item.key} onChange={() => setAvatar(item.key)} />
            <ProfileAvatar avatarKey={item.key} size="small" />{item.label}
          </label>)}
        </div>
      </fieldset>
      <div className={styles.actions}>
        <button type="submit" className={styles.primary}>{busy ? 'Salvando…' : profile ? 'Salvar alterações' : 'Criar perfil'}</button>
        <button type="button" className={styles.secondary} onClick={onCancel}>Cancelar</button>
      </div>
    </fieldset></form>
  </section>;
}

type Mode = { kind: 'list' } | { kind: 'create' } | { kind: 'edit'; profile: ReadingProfile };

function ProfileManager({ subject }: { subject: string }) {
  const reading = useReadingProfile();
  const { guarded, dialog } = useGuardianGate(subject);
  const [avatars, setAvatars] = useState<Avatar[]>([]);
  const [archived, setArchived] = useState<ReadingProfile[] | null>(null);
  const [archivedFailed, setArchivedFailed] = useState(false);
  const [mode, setMode] = useState<Mode>({ kind: 'list' });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(''), [error, setError] = useState('');
  const newButton = useRef<HTMLButtonElement>(null);

  const loadArchived = useCallback(async (signal?: AbortSignal) => {
    try { const value = await getArchivedReadingProfiles(subject, signal); if (!signal?.aborted) { setArchived(value); setArchivedFailed(false); } }
    catch { if (!signal?.aborted) setArchivedFailed(true); }
  }, [subject]);
  useEffect(() => {
    const controller = new AbortController();
    void getProfileAvatars(subject, controller.signal).then(setAvatars).catch(() => { if (!controller.signal.aborted) setAvatars([{ key: DEFAULT_PROFILE_AVATAR, label: 'Livro' }]); });
    void loadArchived(controller.signal);
    return () => controller.abort();
  }, [subject, loadArchived]);

  const run = async (action: () => Promise<unknown>, success: string) => {
    if (busy) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await guarded(action);
      if (result === undefined) return; // Confirmation cancelled: nothing changed.
      setMode({ kind: 'list' });
      setMessage(success);
      await Promise.all([reading.refresh(), loadArchived()]);
    } catch (reason) {
      setError(failureMessage(reason));
      if (reason instanceof AuthenticatedApiError && reason.status === 404) await Promise.all([reading.refresh(), loadArchived()]);
    } finally { setBusy(false); }
  };

  const select = async (id: string | null, name: string) => {
    setError(''); setMessage('');
    try { await reading.selectProfile(id); setMessage(id ? `${name} está lendo agora.` : 'Nenhum perfil selecionado.'); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Não foi possível selecionar este perfil.'); }
  };

  const submit = (draft: ProfileDraft) => {
    if (mode.kind === 'edit') {
      const { profile } = mode;
      const changes = {
        ...(draft.display_name !== profile.display_name ? { display_name: draft.display_name } : {}),
        ...(draft.avatar_key !== profile.avatar_key ? { avatar_key: draft.avatar_key } : {}),
      };
      if (!Object.keys(changes).length) { setMode({ kind: 'list' }); setMessage('Nenhuma alteração para salvar.'); return; }
      void run(() => updateReadingProfile(profile.id, changes, subject), 'Perfil atualizado.');
    } else void run(() => createReadingProfile(draft, subject), `Perfil de ${draft.display_name} criado.`);
  };
  const close = () => { setMode({ kind: 'list' }); requestAnimationFrame(() => newButton.current?.focus()); };

  const active = reading.profiles;
  return <div className={styles.manager} aria-busy={busy}>
    <div className={styles.notice} role="note">
      <p><strong>Uso acompanhado.</strong> Os perfis organizam a leitura de cada pessoa da família. Escolher um perfil infantil não bloqueia o restante da conta: acompanhe a criança enquanto ela usa o aparelho.</p>
    </div>
    <div className={styles.feedback}>
      {message && <p className={styles.success} role="status">{message}</p>}
      {error && <p className={styles.error} role="alert">{error}</p>}
    </div>

    {mode.kind === 'list'
      ? <button ref={newButton} type="button" className={styles.primary} disabled={busy || reading.status !== 'ready'} onClick={() => { setMessage(''); setError(''); setMode({ kind: 'create' }); }}><Plus size={18} aria-hidden="true" />Novo perfil</button>
      : <ProfileForm key={mode.kind === 'edit' ? mode.profile.id : 'new'} avatars={avatars} profile={mode.kind === 'edit' ? mode.profile : undefined} busy={busy} onSubmit={submit} onCancel={close} />}

    <section className={styles.section} aria-labelledby="active-profiles-title">
      <h2 id="active-profiles-title">Perfis ativos</h2>
      {reading.status === 'loading' || reading.status === 'idle' ? <p role="status">Carregando perfis…</p>
        : reading.status === 'error' ? <div className={styles.panel}><p role="alert">{reading.error}</p><button type="button" className={styles.secondary} onClick={() => void reading.refresh()}>Tentar novamente</button></div>
        : !active.length ? <div className={styles.empty}><span className={styles.emptyIcon}><UsersRound size={26} aria-hidden="true" /></span><p>Nenhum perfil ainda. Crie o primeiro para começar.</p></div>
        : <ul className={styles.cards}>{active.map(profile => {
          const current = reading.activeProfile?.id === profile.id;
          const avatarLabel = avatars.find(item => item.key === profile.avatar_key)?.label;
          return <li key={profile.id} className={current ? `${styles.card} ${styles.current}` : styles.card}>
            <div className={styles.cardHead}>
              <ProfileAvatar avatarKey={profile.avatar_key} name={profile.display_name} />
              <div className={styles.cardText}>
                <h3>{profile.display_name}</h3>
                <p>{TYPE_LABEL[profile.profile_type]}{avatarLabel ? ` · ${avatarLabel}` : ''}</p>
                {current && <span className={styles.badge}>Lendo agora</span>}
              </div>
            </div>
            <div className={styles.cardActions}>
              {current
                ? <button type="button" className={styles.secondary} disabled={busy} onClick={() => void select(null, profile.display_name)}>Deixar de usar</button>
                : <button type="button" className={styles.primary} disabled={busy} onClick={() => void select(profile.id, profile.display_name)} aria-label={`Ler com o perfil ${profile.display_name}`}><BookOpenCheck size={17} aria-hidden="true" />Ler com este perfil</button>}
              <button type="button" className={styles.secondary} disabled={busy} onClick={() => { setMessage(''); setError(''); setMode({ kind: 'edit', profile }); }} aria-label={`Editar ${profile.display_name}`}><Pencil size={16} aria-hidden="true" />Editar</button>
              <button type="button" className={styles.secondary} disabled={busy} onClick={() => void run(() => archiveReadingProfile(profile.id, subject), `${profile.display_name} foi arquivado.`)} aria-label={`Arquivar ${profile.display_name}`}><Archive size={16} aria-hidden="true" />Arquivar</button>
            </div>
          </li>;
        })}</ul>}
    </section>

    <section className={styles.section} aria-labelledby="archived-profiles-title">
      <h2 id="archived-profiles-title">Arquivados</h2>
      <p className={styles.hint}>Arquivar esconde o perfil sem apagar o que ele já leu. Você pode restaurar quando quiser.</p>
      {archivedFailed ? <div className={styles.panel}><p role="alert">Não foi possível carregar os perfis arquivados.</p><button type="button" className={styles.secondary} onClick={() => void loadArchived()}>Tentar novamente</button></div>
        : archived === null ? <p role="status">Carregando arquivados…</p>
        : !archived.length ? <p className={styles.hint}>Nenhum perfil arquivado.</p>
        : <ul className={styles.archivedList}>{archived.map(profile => <li key={profile.id}>
          <ProfileAvatar avatarKey={profile.avatar_key} name={profile.display_name} size="small" />
          <span className={styles.archivedName}>{profile.display_name}<small>{TYPE_LABEL[profile.profile_type]}</small></span>
          <button type="button" className={styles.secondary} disabled={busy} onClick={() => void run(() => restoreReadingProfile(profile.id, subject), `${profile.display_name} foi restaurado.`)} aria-label={`Restaurar ${profile.display_name}`}><RotateCcw size={16} aria-hidden="true" />Restaurar</button>
        </li>)}</ul>}
    </section>
    {dialog}
  </div>;
}

export function FamilyProfiles() {
  const auth = useAuth();
  const reading = useReadingProfile();
  const subject = auth.session?.user.id ?? null;
  const restoring = auth.status === 'loading' || (auth.accountStatus === 'loading' && !auth.account);
  return <ProfileFrame>
    <header className={styles.header}>
      <Link className={styles.back} to="/perfil"><ArrowLeft size={18} aria-hidden="true" />Voltar ao Perfil</Link>
      <h1>Perfis da família</h1>
      <p>Um cantinho de leitura para cada pessoa. Para criar ou alterar perfis, pedimos a senha do responsável.</p>
    </header>
    {restoring ? <p className={styles.panel} role="status">Preparando sua conta…</p>
      : !subject ? <div className={styles.panel}><h2>Entre para ver os perfis</h2><p>Os perfis da família ficam disponíveis depois do login do responsável.</p><Link className={styles.primary} to="/login?next=%2Fperfil%2Fperfis">Entrar</Link></div>
      : !auth.account ? <div className={styles.panel}><AccountCompletion key={subject} next="/perfil/perfis" /></div>
      : reading.status === 'disabled' ? <div className={styles.panel}><h2>Em breve</h2><p>Os perfis de leitura ainda não estão disponíveis.</p></div>
      : <ProfileManager key={subject} subject={subject} />}
  </ProfileFrame>;
}
