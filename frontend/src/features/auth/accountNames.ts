/** Matches the backend's normalization and VARCHAR(80) code-point limit. */
export function normalizeAccountName(value: string): string {
  if (/\p{C}/u.test(value)) throw new Error('O nome não pode conter caracteres de controle.');
  const name = value.trim().replace(/\s+/gu, ' ');
  if ([...name].length < 2) throw new Error('Informe seu nome completo, com pelo menos 2 caracteres.');
  if ([...name].length > 80) throw new Error('O nome completo deve ter até 80 caracteres.');
  return name;
}

/** Cosmetic greeting only: this is not a structured given-name/surname split. */
export function greetingName(value: string | null): string {
  return (value ?? '').trim().split(/\s+/u)[0] ?? '';
}
