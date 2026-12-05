// Build info, filled in by Vite at build time (see vite.config.ts `define`).
declare const __APP_VERSION__: string;
declare const __APP_COMMIT__: string;

/** Game version, from package.json. */
export const VERSION: string = __APP_VERSION__;
/** First 7 characters of the commit SHA on CI, or "dev" for local builds. */
export const COMMIT: string = __APP_COMMIT__;
