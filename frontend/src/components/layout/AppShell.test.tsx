import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AppShell } from './AppShell';

vi.mock('../../features/search/SearchPanel', () => ({ SearchPanel: () => null }));
vi.mock('./BottomCornerDecorations', () => ({ BottomCornerDecorations: () => null }));

function open(path: string) {
  return render(<MemoryRouter initialEntries={[path]}><Routes><Route element={<AppShell />}>
    <Route path="*" element={<p>Conteúdo da rota</p>} />
  </Route></Routes></MemoryRouter>);
}

describe('Navegação compartilhada do Perfil', () => {
  it.each(['/perfil', '/perfil/informacoes', '/colecoes'])('disponibiliza a navegação desktop em %s', path => {
    open(path);
    const nav = screen.getByRole('navigation', { name: 'Navegação principal' });
    expect(nav.className).toContain('desktopVisible');
    expect(screen.getAllByRole('link')).toHaveLength(4);
    expect(screen.getByRole('link', { name: path.startsWith('/perfil') ? 'Perfil' : 'Coleções' })).toHaveAttribute('aria-current', 'page');
  });
  it('mantém a política desktop anterior nas outras telas', () => {
    open('/biblioteca');
    expect(screen.getByRole('navigation').className).not.toContain('desktopVisible');
    expect(screen.getByRole('link', { name: 'Biblioteca' })).toHaveAttribute('aria-current', 'page');
  });
  it('não inclui navegação sobre a capa ou o leitor', () => {
    const view = open('/historias/exemplo/ler');
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    view.unmount();open('/historias/exemplo');expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });
});
