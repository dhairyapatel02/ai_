import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Release version of the API and worker, from apps/api/package.json (P15). Read at runtime so it
 * is right however the process starts (`node dist/main.js` in Docker sets no npm_package_version).
 * `src/version.ts` and `dist/version.js` both sit one level below apps/api.
 */
export const APP_VERSION: string = (
  JSON.parse(readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')) as {
    version: string;
  }
).version;
