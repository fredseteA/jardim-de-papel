import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EmailConfirmationNotice, ResendConfirmation } from './EmailConfirmation';
const calls=vi.hoisted(()=>({email:vi.fn(),resend:vi.fn()}));
vi.mock('./familyAuth',()=>({familyEmailIdentity:calls.email,resendFamilyConfirmation:calls.resend}));
beforeEach(()=>{vi.clearAllMocks();calls.email.mockResolvedValue({email:'maria@example.test',confirmed:false});calls.resend.mockResolvedValue(undefined);});
describe('confirmação de e-mail',()=>{
  it('aviso não bloqueante usa evidência do provedor e permite reenvio neutro',async()=>{
    render(<EmailConfirmationNotice subject="parent"/>);expect(await screen.findByText('Confirme seu e-mail')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Reenviar confirmação'}));expect(await screen.findByRole('status')).toHaveTextContent('Se a confirmação estiver pendente');expect(calls.resend).toHaveBeenCalledWith('maria@example.test');
  });
  it('não mostra aviso de pendência quando Supabase confirma e-mail',async()=>{
    calls.email.mockResolvedValue({email:'maria@example.test',confirmed:true});render(<EmailConfirmationNotice subject="parent"/>);
    await waitFor(()=>expect(calls.email).toHaveBeenCalledWith('parent'));expect(screen.queryByText('Confirme seu e-mail')).not.toBeInTheDocument();
  });
  it('falha no reenvio libera botão para nova tentativa',async()=>{
    calls.resend.mockRejectedValueOnce(new Error('Aguarde um pouco.'));render(<ResendConfirmation/>);
    fireEvent.change(screen.getByLabelText('E-mail para confirmação'),{target:{value:'maria@example.test'}});fireEvent.click(screen.getByRole('button',{name:'Reenviar confirmação'}));
    expect(await screen.findByRole('alert')).toHaveTextContent('Aguarde');expect(screen.getByRole('button',{name:'Reenviar confirmação'})).toBeEnabled();
  });
});
