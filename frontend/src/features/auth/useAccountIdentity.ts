import { useEffect, useState } from 'react';
import { familyEmailIdentity } from './familyAuth';

export function useAccountIdentity(subject?: string) {
  const [value, setValue] = useState<{ subject: string; email: string; confirmed: boolean; createdAt?: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true; setValue(null); setFailed(false);
    if (!subject) return;
    void familyEmailIdentity(subject).then(data => { if (active) setValue({ subject, ...data }); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [subject, attempt]);
  return { identity: value?.subject === subject ? value : null, failed, retry: () => setAttempt(v => v + 1) };
}
