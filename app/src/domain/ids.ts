import { v4 as uuidv4 } from 'uuid';

export function newId(): string {
  return uuidv4();
}

/** Stable per-browser-install identifier, used to attribute events for sync & conflict display. */
export function getDeviceId(): string {
  const key = 'noolagam.deviceId';
  let id = localStorage.getItem(key);
  if (!id) {
    id = newId();
    localStorage.setItem(key, id);
  }
  return id;
}
