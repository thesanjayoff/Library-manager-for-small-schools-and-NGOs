import { useLiveQuery } from 'dexie-react-hooks';
import { useDb } from '../context/DbContext';
import { DEFAULT_SETTINGS, getSettings, saveSettings, type AppSettings } from '../domain/settings';

export function useSettings(): { settings: AppSettings; update: (patch: Partial<AppSettings>) => Promise<void> } {
  const db = useDb();
  const settings = useLiveQuery(() => getSettings(db), [db], DEFAULT_SETTINGS);
  return {
    settings: settings ?? DEFAULT_SETTINGS,
    update: async (patch) => {
      await saveSettings(db, patch);
    },
  };
}
