import { Outlet, useLocation } from 'react-router-dom';
import { BottomCornerDecorations } from './BottomCornerDecorations';
import { BottomNavigation } from './BottomNavigation';
import { SearchPanel } from '../../features/search/SearchPanel';
import { SearchProvider } from '../../features/search/SearchProvider';

export function AppShell() {
  const { pathname } = useLocation();
  const hasMobileChrome = !pathname.endsWith('/ler') && !/^\/historias\/[^/]+\/?$/.test(pathname);
  const familyAuth = ['/cadastro', '/login', '/auth/callback', '/esqueci-senha', '/redefinir-senha'].includes(pathname);
  const collectionRoute = pathname === '/colecoes' || pathname.startsWith('/colecoes/');
  const profileRoute = pathname === '/perfil' || pathname.startsWith('/perfil/');
  return <SearchProvider><div className={`relative min-h-dvh bg-cream${familyAuth || profileRoute ? ' overflow-x-clip' : ''}`}><main><Outlet /></main>{hasMobileChrome && <><BottomCornerDecorations /><BottomNavigation visibleOnDesktop={collectionRoute || profileRoute} /></>}<SearchPanel /></div></SearchProvider>;
}
