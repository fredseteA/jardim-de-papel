import { describe, expect, it } from 'vitest';
import { greetingName, normalizeAccountName } from './accountNames';
import { fullName } from './familyAuth';

describe('nome completo canônico', () => {
  it.each(['Ana', 'Ana Maria de Oliveira', 'João Luís da Conceição', 'Érica D’Ávila'])('preserva %s sem presumir sobrenome', name => {
    expect(normalizeAccountName(name)).toBe(name);
  });
  it('normaliza espaços e preserva nomes compostos no cadastro', () => {
    expect(normalizeAccountName('  Ana   Maria  de   Oliveira  ')).toBe('Ana Maria de Oliveira');
    expect(fullName(' Ana Maria ', ' de   Oliveira ')).toBe('Ana Maria de Oliveira');
    expect(greetingName(' Ana Maria de Oliveira ')).toBe('Ana');
    expect(greetingName(null)).toBe('');
  });
  it.each(['', ' ', 'A', 'A'.repeat(81), 'Nome\nTeste', 'Nome\u0000Teste'])('recusa nome inválido sem adaptar os dados', name => {
    expect(() => normalizeAccountName(name)).toThrow();
  });
  it('aplica o limite de caracteres do PostgreSQL após normalizar', () => {
    expect(normalizeAccountName(' '+ 'Á'.repeat(80) +' ')).toHaveLength(80);
    expect([...normalizeAccountName('𐐀'.repeat(80))]).toHaveLength(80);
  });
});
