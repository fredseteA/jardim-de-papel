export const CONTINUE_READING_LIMIT = 10;

/** "faltam cerca de 3 min", from the editorial duration and the share already read. */
export function remainingText(percentage: number, estimatedMinutes?: number): string | null {
  if (!estimatedMinutes || estimatedMinutes <= 0) return null;
  const minutes = Math.max(1, Math.ceil(estimatedMinutes * (100 - percentage) / 100));
  return `faltam cerca de ${minutes} min`;
}
