import type { ReactNode } from 'react';
import { HomeHeader } from '../discovery/HomeHeader';
import styles from './ProfileFrame.module.css';

/** Shared presentation only; account and session state stay in their providers. */
export function ProfileFrame({ children }: { children: ReactNode }) {
  return <div className={styles.page}><div className={styles.content}>
    <HomeHeader showActions={false} />
    {children}
  </div></div>;
}
