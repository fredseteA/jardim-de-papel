import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthState } from '../features/auth/AuthContext';
import { ProfilePage } from './ProfilePage';
import { readReaderSettings } from '../features/reader/logic/readerCore';
import { ReadingProfileContext, type ReadingProfileState } from '../features/reading-profiles/ReadingProfileContext';

const calls=vi.hoisted(()=>({name:vi.fn(),email:vi.fn()}));
vi.mock('../features/discovery/HomeHeader',()=>({HomeHeader:()=> <span>Jardim de Papel</span>}));
vi.mock('../features/auth/familyAuth',async original=>({...await original<typeof import('../features/auth/familyAuth')>(),confirmedRegistrationName:calls.name,familyEmailIdentity:calls.email}));
let auth:AuthState;
beforeEach(()=>{
  vi.clearAllMocks();localStorage.clear();
  localStorage.setItem('jardim-de-papel:profile-name','Nome antigo privado');
  localStorage.setItem('jardim-de-papel:favorites','["old-private-favorite"]');
  auth={status:'unauthenticated',session:null,account:null,accountStatus:'idle',error:null,retry:vi.fn(),updateDisplayName:vi.fn().mockResolvedValue(undefined),bootstrap:vi.fn().mockResolvedValue(undefined),signOut:vi.fn().mockResolvedValue(undefined)};
  calls.name.mockResolvedValue('Nome do cadastro');calls.email.mockResolvedValue({email:'test@example.test',confirmed:true});
});
function tree(){return <AuthContext.Provider value={auth}><MemoryRouter><ProfilePage/></MemoryRouter></AuthContext.Provider>;}
function connected(){auth={...auth,status:'authenticated',session:{user:{id:'parent'}} as AuthState['session'],account:{id:'account',role:'reader',display_name:'Maria da conta'},accountStatus:'ready'};}
describe('Perfil e identidade familiar',()=>{
  it('mostra atividade indisponível em vez de importar contagens locais',async()=>{
    connected();render(tree());await screen.findByText('test@example.test');
    expect(screen.queryByLabelText('Informação ainda indisponível')).not.toBeInTheDocument();
    expect(screen.getByText(/Histórias iniciadas, favoritos e histórias concluídas ficarão reunidos aqui/)).toBeInTheDocument();
    expect(screen.getByRole('link',{name:'Explorar a Biblioteca'})).toHaveAttribute('href','/biblioteca');
    expect(screen.queryByRole('link',{name:/Continuar lendo|Minhas favoritas|Histórico de leitura/})).not.toBeInTheDocument();
    expect(screen.queryByText('Em breve nos perfis de leitura')).not.toBeInTheDocument();
    const card=screen.getByRole('region',{name:'Conta do responsável'});
    expect(card).not.toHaveTextContent('Histórias iniciadas');
    expect(screen.getAllByRole('heading',{level:2}).map(h=>h.textContent)).toEqual(['Olá, Maria!','Minha família','Minha biblioteca','Conta e preferências','Ajuda e suporte']);
  });
  it('com perfis habilitados, Minha família leva à gestão de perfis e mostra quem está lendo',async()=>{
    connected();
    const reading={status:'ready',profiles:[],activeProfile:{display_name:'Bia'},error:null,refresh:vi.fn(),selectProfile:vi.fn()} as unknown as ReadingProfileState;
    render(<ReadingProfileContext.Provider value={reading}>{tree()}</ReadingProfileContext.Provider>);await screen.findByText('test@example.test');
    expect(screen.getByRole('link',{name:'Gerenciar perfis'})).toHaveAttribute('href','/perfil/perfis');expect(screen.getByText('Lendo agora: Bia.')).toBeInTheDocument();
  });
  it('sem a flag, Minha família continua apenas informativa',async()=>{
    connected();render(tree());await screen.findByText('test@example.test');expect(screen.queryByRole('link',{name:'Gerenciar perfis'})).not.toBeInTheDocument();
  });
  it('preferências reais do leitor usam a persistência existente',async()=>{
    connected();render(tree());await screen.findByText('test@example.test');fireEvent.click(screen.getByText('Preferências de leitura'));fireEvent.click(screen.getByLabelText('Reduzir movimentos'));expect(readReaderSettings().reduceMotion).toBe(true);
  });
  it('abre informações pessoais por uma rota dedicada e mantém identidade na renovação',async()=>{
    connected();const view=render(tree());await screen.findByText('test@example.test');expect(screen.getByRole('link',{name:'Editar informações'})).toHaveAttribute('href','/perfil/informacoes');
    auth={...auth,accountStatus:'loading'};view.rerender(tree());expect(screen.getByText('Maria da conta')).toBeInTheDocument();
  });
  it('cadastro incompleto mantém a Biblioteca acessível sem pedir confirmação de e-mail',async()=>{
    connected();auth={...auth,status:'error',account:null,accountStatus:'error',error:'Serviço pendente'};render(tree());
    expect(await screen.findByText('Nome do cadastro')).toBeInTheDocument();expect(screen.getByRole('link',{name:'Continuar na biblioteca'})).toHaveAttribute('href','/biblioteca');expect(screen.queryByRole('heading',{name:'Informações da conta'})).not.toBeInTheDocument();expect(screen.queryByText('Confirme seu e-mail')).not.toBeInTheDocument();
  });
  it('visitante não recebe dados locais antigos, estatísticas pessoais ou logout',()=>{
    render(tree());expect(screen.getByText('Você está explorando como visitante.')).toBeInTheDocument();
    expect(screen.getByRole('link',{name:'Entrar'})).toHaveAttribute('href','/login');expect(screen.getByRole('link',{name:'Criar conta'})).toHaveAttribute('href','/cadastro');
    expect(screen.queryByText('Nome antigo privado')).not.toBeInTheDocument();expect(screen.queryByRole('button',{name:/Sair da conta/})).not.toBeInTheDocument();
    expect(screen.queryByRole('heading',{name:'Minha biblioteca'})).not.toBeInTheDocument();expect(localStorage.getItem('jardim-de-papel:profile-name')).toBe('Nome antigo privado');
  });
  it('restauração não mostra temporariamente dados privados nem ações de visitante',()=>{
    auth.status='loading';render(tree());expect(screen.getByRole('status')).toHaveTextContent('Preparando');expect(screen.queryByRole('link',{name:'Entrar'})).not.toBeInTheDocument();
  });
  it('sessão com schema indisponível é pendente, mantém nome do cadastro e pode tentar novamente',async()=>{
    connected();auth={...auth,status:'error',account:null,accountStatus:'error',error:'Serviço pendente'};render(tree());
    expect(await screen.findByText('Nome do cadastro')).toBeInTheDocument();expect(screen.getByRole('heading',{name:'Complete seu cadastro'})).toBeInTheDocument();
    expect(screen.queryByLabelText('Nome completo do responsável')).not.toBeInTheDocument();expect(screen.queryByRole('button',{name:/Sair da conta/})).not.toBeInTheDocument();
    expect(screen.getByRole('button',{name:/Encerrar este acesso/})).toBeInTheDocument();expect(screen.queryByRole('heading',{name:'Minha biblioteca'})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Tentar concluir novamente'}));await waitFor(()=>expect(auth.bootstrap).toHaveBeenCalledWith('Nome do cadastro'));
  });
  it('conta pronta usa nome do backend e reflete troca de conta e logout sem reaproveitar dados',async()=>{
    connected();const view=render(tree());expect(screen.getByText('Maria da conta')).toBeInTheDocument();
    auth={...auth,session:{user:{id:'other'}} as AuthState['session'],account:{id:'other-account',role:'reader',display_name:'Outra responsável'}};view.rerender(tree());
    expect(screen.getByText('Outra responsável')).toBeInTheDocument();expect(screen.queryByText('Maria da conta')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:/Sair da conta/}));await waitFor(()=>expect(auth.signOut).toHaveBeenCalledOnce());
    auth={...auth,status:'unauthenticated',session:null,account:null,accountStatus:'idle'};view.rerender(tree());
    expect(screen.getByRole('link',{name:'Entrar'})).toBeInTheDocument();expect(screen.queryByText('Outra responsável')).not.toBeInTheDocument();
  });
  it('falha de logout não afirma que a sessão foi encerrada',async()=>{
    connected();auth.signOut=vi.fn().mockRejectedValue(new Error('offline'));render(tree());fireEvent.click(screen.getByRole('button',{name:/Sair da conta/}));
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível sair');expect(screen.getByText('Maria da conta')).toBeInTheDocument();
  });
  it('logout em andamento bloqueia reenvio e mantém a identificação até terminar',async()=>{
    connected();let finish!:()=>void;auth.signOut=vi.fn(()=>new Promise<void>(resolve=>{finish=resolve;}));
    render(tree());await screen.findByText('test@example.test');fireEvent.click(screen.getByRole('button',{name:'Sair da conta'}));
    const button=screen.getByRole('button',{name:'Encerrando acesso…'});expect(button).toBeDisabled();fireEvent.click(button);expect(auth.signOut).toHaveBeenCalledOnce();
    finish();await waitFor(()=>expect(screen.getByRole('button',{name:'Sair da conta'})).toBeEnabled());
  });
  it('preserva nome e e-mail longos completos e oferece nova tentativa para o e-mail',async()=>{
    connected();auth.account={...auth.account!,display_name:'Maria Aparecida de Albuquerque e Vasconcelos'};
    calls.email.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({email:'responsavel.com.email.muito.longo@exemplo.test',confirmed:true});
    render(tree());fireEvent.click(await screen.findByRole('button',{name:'Tentar carregar e-mail'}));
    expect(await screen.findByText('responsavel.com.email.muito.longo@exemplo.test')).toBeInTheDocument();
    expect(screen.getByText('Maria Aparecida de Albuquerque e Vasconcelos')).toBeInTheDocument();
  });
});
