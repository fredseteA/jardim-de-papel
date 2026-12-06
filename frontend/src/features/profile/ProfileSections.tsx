import { BookOpen, ChevronRight, Pencil, Sprout, UserRound, UsersRound } from 'lucide-react';
import { Link } from 'react-router-dom';
import { greetingName } from '../auth/accountNames';
import styles from './ProfileSections.module.css';

type IdentityCardProps = {
  name: string | null;
  email?: string;
  emailFailed: boolean;
  onRetryEmail: () => void;
};

export function ProfileIdentityCard({ name, email, emailFailed, onRetryEmail }: IdentityCardProps) {
  const first = greetingName(name);
  return <section className={styles.identityCard} aria-label="Conta do responsável">
    <div className={styles.identity}>
      <span className={styles.avatar} aria-hidden="true"><UserRound size={32} /><span className={styles.avatarLeaf}><Sprout size={14} /></span></span>
      <div className={styles.identityText}>
        <span className={styles.kicker}>Conta do responsável</span>
        <h2>{first ? `Olá, ${first}!` : 'Olá, seja bem-vindo!'}</h2>
        <p className={styles.fullName}>{name || 'Nome não informado'}</p>
        {email !== undefined ? <p className={styles.email}>{email}</p> : emailFailed ?
          <button className={styles.retry} onClick={onRetryEmail}>Tentar carregar e-mail</button> :
          <p className={styles.email} role="status">Carregando e-mail…</p>}
      </div>
    </div>
    <Link className={styles.edit} to="/perfil/informacoes"><Pencil size={16} aria-hidden="true" />Editar informações</Link>
  </section>;
}

/** `profilesEnabled` comes from the reading-profile flag; the section stays informative when off. */
export function ProfileFamilySection({ profilesEnabled = false, activeName = null }: { profilesEnabled?: boolean; activeName?: string | null }) {
  return <section className={styles.section} aria-labelledby="profile-family-title">
    <h2 id="profile-family-title">Minha família</h2>
    <div className={styles.family}>
      <span className={styles.icon}><UsersRound size={25} aria-hidden="true" /></span>
      {profilesEnabled ? <div>
        <h3>Um jardim para cada leitor.</h3>
        <p>{activeName ? `Lendo agora: ${activeName}.` : 'Crie perfis para cada pessoa da família e escolha quem está lendo.'}</p>
        <Link className={styles.libraryLink} to="/perfil/perfis">Gerenciar perfis<ChevronRight size={18} aria-hidden="true" /></Link>
      </div> : <div><h3>Um jardim para cada leitor.</h3><p>Os perfis individuais da família estarão disponíveis em uma próxima etapa.</p></div>}
    </div>
  </section>;
}

export function ProfileLibrarySection() {
  return <section className={styles.section} aria-labelledby="profile-library-title">
    <h2 id="profile-library-title">Minha biblioteca</h2>
    <div className={styles.library}>
      <div className={styles.libraryIntro}><span className={styles.icon}><BookOpen size={24} aria-hidden="true" /></span><div>
        <h3>Sua próxima aventura está aqui</h3><p>Encontre uma história para ler em família.</p>
      </div></div>
      <Link className={styles.libraryLink} to="/biblioteca">Explorar a Biblioteca<ChevronRight size={18} aria-hidden="true" /></Link>
      <p className={styles.activityNote}>Histórias iniciadas, favoritos e histórias concluídas ficarão reunidos aqui quando os perfis de leitura estiverem disponíveis.</p>
    </div>
  </section>;
}
