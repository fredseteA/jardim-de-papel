import { StrictMode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthState } from './AuthContext';
import { FamilyCallback, FamilyCredentials } from './FamilyAuthPages';
import { AccountCompletion } from './AccountCompletion';
import { SearchProvider } from '../search/SearchProvider';
const calls=vi.hoisted(()=>({signup:vi.fn(),login:vi.fn(),callback:vi.fn(),name:vi.fn()}));
vi.mock('./familyAuth',async original=>({...await original<typeof import('./familyAuth')>(),signUpFamily:calls.signup,signInFamily:calls.login,completeFamilyCallback:calls.callback,confirmedRegistrationName:calls.name}));
let auth:AuthState;
beforeEach(()=>{vi.clearAllMocks();auth={status:'unauthenticated',session:null,account:null,accountStatus:'idle',error:null,retry:vi.fn(),updateDisplayName:vi.fn().mockResolvedValue(undefined),bootstrap:vi.fn().mockResolvedValue(undefined),signOut:vi.fn()};calls.signup.mockResolvedValue({confirmationRequired:true});calls.name.mockResolvedValue('Maria Silva');});
afterEach(()=>{vi.restoreAllMocks();});
function open(element=<FamilyCredentials mode="signup"/>,strict=false){const content=<AuthContext.Provider value={auth}><MemoryRouter><SearchProvider><Routes><Route path="/" element={element}/><Route path="/perfil" element={<p>Destino perfil</p>}/></Routes></SearchProvider></MemoryRouter></AuthContext.Provider>;return render(strict?<StrictMode>{content}</StrictMode>:content);}
function field(name:string,value:string){fireEvent.change(screen.getByLabelText(name,{exact:true}),{target:{value}});}
describe('formulários familiares',()=>{
  it('leva uma sessão nova ao Perfil sem impor conclusão na tela de cadastro',async()=>{
    auth={...auth,status:'authenticated',session:{user:{id:'parent'}} as AuthState['session'],account:null,accountStatus:'not-provisioned'};
    open();expect(await screen.findByText('Destino perfil')).toBeInTheDocument();expect(screen.queryByRole('heading',{name:'Complete seu cadastro'})).not.toBeInTheDocument();
  });
  it('falha temporária no provisionamento não retém uma sessão válida no login',async()=>{
    auth={...auth,status:'error',session:{user:{id:'parent'}} as AuthState['session'],account:null,accountStatus:'error',error:'Serviço temporariamente indisponível'};
    open(<FamilyCredentials mode="login"/>);expect(await screen.findByText('Destino perfil')).toBeInTheDocument();
  });
  it('aguarda restauração antes de mostrar um formulário de visitante',()=>{
    auth.status='loading';open();expect(screen.getByRole('status')).toHaveTextContent('Restaurando');expect(screen.queryByLabelText('Nome')).not.toBeInTheDocument();
  });
  it('falha ao recuperar nome não solicita o nome outra vez',async()=>{
    calls.name.mockRejectedValue(new Error('offline'));auth={...auth,status:'error',session:{user:{id:'parent'}} as AuthState['session'],accountStatus:'error'};open(<AccountCompletion/>);
    expect(await screen.findByRole('button',{name:'Buscar meus dados novamente'})).toBeInTheDocument();expect(screen.queryByLabelText('Nome completo do responsável')).not.toBeInTheDocument();expect(auth.bootstrap).not.toHaveBeenCalled();
    calls.name.mockResolvedValue('Maria Silva');fireEvent.click(screen.getByRole('button',{name:'Buscar meus dados novamente'}));expect(await screen.findByText('Maria Silva')).toBeInTheDocument();
  });
  it('solicita nome somente se os metadados realmente não o contêm',async()=>{
    calls.name.mockResolvedValue(null);auth={...auth,status:'authenticated',session:{user:{id:'parent'}} as AuthState['session'],accountStatus:'not-provisioned'};open(<AccountCompletion/>);
    await screen.findByLabelText('Nome completo do responsável');field('Nome completo do responsável','Maria Silva');fireEvent.click(screen.getByRole('button',{name:'Concluir cadastro'}));await waitFor(()=>expect(auth.bootstrap).toHaveBeenCalledExactlyOnceWith('Maria Silva'));
  });
  it('oferece campos acessíveis e envia cadastro completo',async()=>{
    open();field('Nome','Maria');field('Sobrenome','Silva');field('E-mail','maria@example.test');field('Senha','UmaSenha123');field('Confirmar senha','UmaSenha123');
    fireEvent.click(screen.getByRole('button',{name:'Mostrar senha'}));expect(screen.getByLabelText('Senha',{exact:true})).toHaveAttribute('type','text');
    fireEvent.click(screen.getByRole('button',{name:'Criar minha conta'}));expect(await screen.findByRole('heading',{name:'Confira seu acesso'})).toBeInTheDocument();expect(calls.signup).toHaveBeenCalledWith('Maria','Silva','maria@example.test','UmaSenha123','UmaSenha123');
  });
  it('mostra erro e libera login para outra tentativa',async()=>{
    calls.login.mockRejectedValueOnce(new Error('E-mail ou senha inválidos.'));open(<FamilyCredentials mode="login"/>);field('E-mail','maria@example.test');field('Senha','errada');
    fireEvent.click(screen.getByRole('button',{name:'Entrar no Jardim de Papel'}));expect(await screen.findByRole('alert')).toHaveTextContent('inválidos');expect(screen.getByRole('button',{name:'Entrar no Jardim de Papel'})).toBeEnabled();expect(screen.getByRole('link',{name:'Esqueceu sua senha?'})).toHaveAttribute('href','/esqueci-senha');
  });
  it('restaura sessão pronta e usa destino existente',async()=>{
    auth={...auth,status:'authenticated',session:{user:{id:'parent'}} as AuthState['session'],account:{id:'account',role:'reader',display_name:'Maria'},accountStatus:'ready'};open(<FamilyCredentials mode="login"/>);expect(await screen.findByText('Destino perfil')).toBeInTheDocument();expect(calls.login).not.toHaveBeenCalled();
  });
  it('callback roda uma vez em StrictMode e apresenta link inválido',async()=>{
    calls.callback.mockRejectedValue(new Error('Link expirado.'));open(<FamilyCallback/>,true);expect(await screen.findByRole('alert')).toHaveTextContent('expirado');expect(calls.callback).toHaveBeenCalledOnce();
  });
  it('provisiona com nome da identidade confirmada sem repetir cadastro',async()=>{
    auth={...auth,status:'authenticated',session:{user:{id:'parent'}} as AuthState['session'],accountStatus:'not-provisioned'};open(<AccountCompletion/>,true);
    await waitFor(()=>expect(auth.bootstrap).toHaveBeenCalledExactlyOnceWith('Maria Silva'));expect(calls.signup).not.toHaveBeenCalled();
  });
  it('falha de schema não bloqueia a tela e permite nova tentativa com nome explícito',async()=>{
    auth={...auth,status:'error',session:{user:{id:'parent'}} as AuthState['session'],accountStatus:'error',error:'Serviço indisponível',bootstrap:vi.fn().mockRejectedValueOnce(new Error('Migration pendente.'))};open(<AccountCompletion/>);
    expect(await screen.findByText('Maria Silva')).toBeInTheDocument();expect(screen.queryByLabelText('Nome completo do responsável')).not.toBeInTheDocument();fireEvent.click(screen.getByRole('button',{name:'Tentar concluir novamente'}));expect(await screen.findByText('Migration pendente.')).toBeInTheDocument();expect(screen.getByRole('button',{name:'Tentar concluir novamente'})).toBeEnabled();expect(calls.signup).not.toHaveBeenCalled();
  });
});
