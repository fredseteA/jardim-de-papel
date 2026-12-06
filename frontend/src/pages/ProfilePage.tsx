import { useContext, useState } from 'react';
import { ReadingProfileContext } from '../features/reading-profiles/ReadingProfileContext';
import { ChevronRight, CircleHelp, Leaf, LogOut, Mail, Settings2, ShieldCheck, Sprout, UserRound, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ProfileFrame } from '../features/profile/ProfileFrame';
import { ProfileFamilySection, ProfileIdentityCard, ProfileLibrarySection } from '../features/profile/ProfileSections';
import { useAuth } from '../features/auth/AuthContext';
import { AccountCompletion } from '../features/auth/AccountCompletion';
import { useAccountIdentity } from '../features/auth/useAccountIdentity';
import { readReaderSettings, writeReaderSettings, type ReaderSettings } from '../features/reader/logic/readerCore';
import { READER_TEXT_SIZE } from '../lib/readerTextSettings';
import styles from './ProfilePage.module.css';

function Row({ icon: Icon, title, description, to }: { icon: LucideIcon; title: string; description: string; to: string }) {
  return <Link className={styles.row} to={to}><span className={styles.icon}><Icon size={21} aria-hidden="true" /></span><span><strong>{title}</strong><small>{description}</small></span><ChevronRight size={19} aria-hidden="true" /></Link>;
}
function ReadingPreferences() {
  const [settings, setSettings] = useState(readReaderSettings);
  const update = (next: ReaderSettings) => { setSettings(next); writeReaderSettings(next); };
  return <details className={styles.details}><summary className={styles.row}><span className={styles.icon}><Settings2 size={21} aria-hidden="true" /></span><span><strong>Preferências de leitura</strong><small>Texto, contraste e movimento</small></span><ChevronRight size={19} aria-hidden="true" /></summary><div className={styles.preferences}>
    <p>Preferências deste dispositivo, compartilhadas com o leitor. A orientação acompanha a tela; o convite para girar aparece durante a leitura.</p>
    <label>Tamanho do texto <output>{settings.fontSize}px</output><input type="range" min={READER_TEXT_SIZE.min} max={READER_TEXT_SIZE.max} step={READER_TEXT_SIZE.step} value={settings.fontSize} onChange={e => update({ ...settings, fontSize: Number(e.target.value) })} /></label>
    <label>Contraste do texto<select value={settings.contrast} onChange={e => update({ ...settings, contrast: e.target.value as ReaderSettings['contrast'] })}><option value="auto">Padrão</option><option value="dark">Escuro</option><option value="light">Claro</option></select></label>
    <label className={styles.checkbox}><input type="checkbox" checked={settings.reduceMotion} onChange={e => update({ ...settings, reduceMotion: e.target.checked })} />Reduzir movimentos</label>
  </div></details>;
}
export function ProfilePage() {
  const auth = useAuth();
  // Optional: pages rendered without the provider keep the informative section.
  const reading = useContext(ReadingProfileContext);
  const subject = auth.session?.user.id;
  const { identity, failed, retry } = useAccountIdentity(subject);
  const [logoutError, setLogoutError] = useState('');
  const [loggingOut, setLoggingOut] = useState(false);
  const ready = !!auth.session && !!auth.account;
  const restoring = auth.status === 'loading' || (auth.accountStatus === 'loading' && !auth.account);
  async function logout() {
    if (loggingOut) return;
    setLogoutError(''); setLoggingOut(true);
    try { await auth.signOut(); }
    catch { setLogoutError('Não foi possível sair agora. Tente novamente.'); }
    finally { setLoggingOut(false); }
  }
  return <ProfileFrame>
    <header className={styles.intro}><span className={styles.eyebrow}><Leaf size={14} aria-hidden="true" />Seu cantinho no Jardim</span><h1>Meu Perfil</h1><p>Sua biblioteca, sua família e suas preferências em um só lugar.</p></header>
    {restoring ? <div className={styles.panel} role="status">Preparando sua conta…</div> : !auth.session ? <section className={styles.guest}>
      <span className={styles.avatar}><UserRound size={35} aria-hidden="true" /></span><h2>Bem-vindo ao Jardim</h2><p>Você está explorando como visitante.</p><p>Crie sua conta de responsável para ter seu próprio cantinho.</p>
      {auth.error && <p role="alert">{auth.error}</p>}{auth.status === 'error' && <button className={styles.secondary} onClick={() => void auth.retry()}>Tentar restaurar acesso</button>}
      <div className={styles.actions}><Link className={styles.primary} to="/login">Entrar</Link><Link className={styles.secondary} to="/cadastro">Criar conta</Link></div><Link className={styles.textLink} to="/biblioteca">Explorar a Biblioteca</Link>
    </section> : ready ? <>
      <ProfileIdentityCard name={auth.account?.display_name ?? null} email={identity?.email} emailFailed={failed} onRetryEmail={retry} />
      <ProfileFamilySection profilesEnabled={!!reading && reading.status !== 'disabled'} activeName={reading?.activeProfile?.display_name ?? null} />
      <ProfileLibrarySection />
      <section className={styles.section}><h2>Conta e preferências</h2><div className={styles.group}><Row icon={UserRound} title="Informações pessoais" description="Seu nome e seus dados de conta" to="/perfil/informacoes" /><Row icon={ShieldCheck} title="Segurança e senha" description="Redefina sua senha com segurança" to="/esqueci-senha" /><ReadingPreferences /><Row icon={Mail} title="E-mail e verificação" description="Consulte seu e-mail de acesso" to="/perfil/informacoes#email" /></div></section>
    </> : <div className={styles.panel}><AccountCompletion key={subject} next="/perfil" /></div>}
    <section className={styles.section}><h2>Ajuda e suporte</h2><div className={styles.group}><details className={styles.details}><summary className={styles.row}><span className={styles.icon}><CircleHelp size={21} aria-hidden="true" /></span><span><strong>Precisa de ajuda?</strong><small>Respostas para explorar o Jardim</small></span><ChevronRight size={19} aria-hidden="true" /></summary><p className={styles.answer}>Na Biblioteca, escolha uma história e toque em Começar a aventura. Durante a leitura, use as setas para navegar e as configurações para ajustar o texto. Seus dados de conta ficam em Informações pessoais.</p></details><details className={styles.details}><summary className={styles.row}><span className={styles.icon}><Sprout size={21} aria-hidden="true" /></span><span><strong>Sobre o Jardim de Papel</strong><small>Histórias para crescer com imaginação</small></span><ChevronRight size={19} aria-hidden="true" /></summary><p className={styles.answer}>Um lugar para descobrir histórias infantis ilustradas em família. Com um perfil de leitura escolhido, o progresso de cada história fica salvo na conta e continua em qualquer aparelho. Sem perfil, o progresso fica só neste aparelho. Os favoritos, por enquanto, ficam neste aparelho.</p></details></div></section>
    {auth.session && !restoring && <button className={styles.logout} disabled={loggingOut} onClick={() => void logout()}><LogOut size={21} aria-hidden="true" />{loggingOut ? 'Encerrando acesso…' : ready ? 'Sair da conta' : 'Encerrar este acesso'}</button>}{logoutError && <p className={styles.error} role="alert">{logoutError}</p>}
  </ProfileFrame>;
}
