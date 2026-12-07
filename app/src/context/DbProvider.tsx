import { useEffect, useState, type ReactNode } from 'react';
import { DbContext } from './DbContext';
import { getDb } from '../db/schema';
import { APP_NAME } from '../config';

export function DbProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [db] = useState(() => getDb());

  useEffect(() => {
    db.open().then(() => setReady(true));
  }, [db]);

  if (!ready) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', fontSize: 20 }}>
        {APP_NAME}…
      </div>
    );
  }

  return <DbContext.Provider value={db}>{children}</DbContext.Provider>;
}
