import styles from './FamilyProfiles.module.css';

/** Placeholder until the illustrated avatars exist: a colored seal per catalog key. */
const COLORS: Record<string, string> = {
  book: '#e4bd68', rabbit: '#dcc8b2', fox: '#e9a46c', owl: '#c3a98a', deer: '#d1ad86', bird: '#9fc3d3', flower: '#e7aec0',
};

/** Decorative: without `name` it is only a color swatch (used inside labels of the picker). */
export function ProfileAvatar({ avatarKey, name, size = 'large' }: { avatarKey: string; name?: string; size?: 'large' | 'small' }) {
  const initial = name ? [...name.trim()][0]?.toLocaleUpperCase('pt-BR') ?? '' : '';
  return <span className={size === 'large' ? styles.avatar : styles.avatarSmall} style={{ background: COLORS[avatarKey] ?? COLORS.book }} aria-hidden="true">{initial}</span>;
}
