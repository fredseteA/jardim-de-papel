// Isolated visual fixture. No real session, network writes or production routes.
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Session, User } from '@supabase/supabase-js';
import { AuthContext, type AuthState } from '../../src/features/auth/AuthContext';
import { ProfilePage } from '../../src/pages/ProfilePage';
import { AccountInformation } from '../../src/features/auth/AccountInformation';
import { AppShell } from '../../src/components/layout/AppShell';
import { supabase } from '../../src/lib/supabase';
import '../../src/styles/globals.css';
const params = new URLSearchParams(location.search);
const long = params.has('long');
const user = { id:'visual-profile-only',email:long ? 'responsavel.com.endereco.extenso.para.validacao@demonstracao.example.test' : 'demonstracao@example.test',email_confirmed_at:'2026-01-01T12:00:00Z',created_at:'2026-01-01T12:00:00Z',user_metadata:{full_name:'Responsável Demonstração'} } as User;
if(supabase) supabase.auth.getUser = async () => ({data:{user},error:null});
// Use the real shared shell, including its desktop navigation policy.
const router = createMemoryRouter([{element:<AppShell/>,children:[{path:'/',element:<ProfilePage/>},{path:'/perfil',element:<ProfilePage/>},{path:'/perfil/informacoes',element:<AccountInformation/>},{path:'/biblioteca',element:<p>Destino Biblioteca — demonstração visual isolada</p>},{path:'/esqueci-senha',element:<p>Destino recuperação — demonstração visual isolada</p>}]}],{initialEntries:[params.has('info')?'/perfil/informacoes':'/perfil']});
const queryClient = new QueryClient({defaultOptions:{queries:{retry:false}}});
export function Fixture(){
  const[name,setName]=useState(long?'Maria Aparecida de Albuquerque e Vasconcelos Demonstração':'Responsável Demonstração');
  const[guest,setGuest]=useState(params.has('guest'));
  const pending=params.has('pending');
  const auth:AuthState={status:params.has('loading')?'loading':guest?'unauthenticated':pending?'error':'authenticated',session:guest?null:{user} as Session,account:guest||pending?null:{id:'visual-account-only',display_name:name,role:'reader'},accountStatus:guest?'idle':pending?'error':'ready',error:pending?'Falha temporária demonstrativa. Nenhuma conta real foi alterada.':null,retry:async()=>{},bootstrap:async()=>{throw new Error('Falha demonstrativa de provisionamento');},updateDisplayName:async value=>{setName(value);},signOut:async()=>{if(params.has('logout-error'))throw new Error('Falha demonstrativa de logout');setGuest(true);}};
  return <QueryClientProvider client={queryClient}><AuthContext.Provider value={auth}><p style={{margin:0,padding:'4px',textAlign:'center',fontSize:12,background:'#e7eddb'}}>Demonstração visual — dados fictícios isolados</p><RouterProvider router={router}/></AuthContext.Provider></QueryClientProvider>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
