import { openDb } from './db.ts';
import { createNoolagamServer } from './http.ts';

try {
  process.loadEnvFile('.env');
} catch {
  // no .env file — fine, env vars may be set another way (Docker, shell, etc.)
}

const PORT = Number(process.env.PORT ?? 8787);
const DATA_PATH = process.env.NOOLAGAM_DATA_PATH ?? './data/noolagam-sync.sqlite';
const SYNC_KEY = process.env.NOOLAGAM_SYNC_KEY; // optional shared secret for the sync endpoint

const db = openDb(DATA_PATH);
const server = createNoolagamServer({ db, syncKey: SYNC_KEY });

server.listen(PORT, () => {
  console.log(`Noolagam sync server listening on http://localhost:${PORT}`);
  console.log(`Data file: ${DATA_PATH}`);
  console.log(SYNC_KEY ? 'Sync endpoint requires X-Noolagam-Key header.' : 'WARNING: no NOOLAGAM_SYNC_KEY set — sync endpoint is open. Set one before exposing this server beyond a trusted LAN.');
});
