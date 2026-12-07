import { createContext, useContext } from 'react';
import type { NoolagamDB } from '../db/schema';

export const DbContext = createContext<NoolagamDB | null>(null);

export function useDb(): NoolagamDB {
  const db = useContext(DbContext);
  if (!db) throw new Error('useDb() called outside <DbProvider>');
  return db;
}
