/**
 * Single source of truth for the product name and a handful of global
 * settings that must not be scattered across the codebase. Rename the
 * app by changing APP_NAME here only.
 */
export const APP_NAME = 'Noolagam';

/** Shown under the app name on splash/login screens. */
export const APP_TAGLINE_EN = 'A library manager for small schools and NGOs';
export const APP_TAGLINE_TA = 'சிறு பள்ளிகள் மற்றும் தன்னார்வ நிறுவனங்களுக்கான நூலக மேலாளர்';

/** Contact email used to identify this app to third-party metadata APIs. Override in Settings. */
export const DEFAULT_CONTACT_EMAIL = 'library-admin@example.org';

/** IndexedDB database name. */
export const DB_NAME = 'noolagam';

/** Default number of days after a return before the borrower link is anonymized. */
export const DEFAULT_RETENTION_DAYS = 30;

/** Open Library: be polite — max requests/sec when identified via User-Agent. */
export const OPEN_LIBRARY_RATE_LIMIT_PER_SEC = 3;
export const OPEN_LIBRARY_RATE_LIMIT_ANONYMOUS_PER_SEC = 1;

/** Google Books free quota is roughly 1000 requests/day without an API key. */
export const GOOGLE_BOOKS_DAILY_QUOTA_NO_KEY = 1000;
