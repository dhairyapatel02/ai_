// Copies docs/PRIVACY.md into the web app as a TypeScript string module, so the public /privacy
// page ships the same text on Vercel and in the Docker image (P15).
//   node scripts/sync-privacy-notice.mjs           write apps/web/src/content/privacy-notice.ts
//   node scripts/sync-privacy-notice.mjs --check   exit 1 if the module is out of date (CI)
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';

const SOURCE = 'docs/PRIVACY.md';
const TARGET = 'apps/web/src/content/privacy-notice.ts';
const markdown = readFileSync(SOURCE, 'utf8');
const output = `// Generated from ${SOURCE} by scripts/sync-privacy-notice.mjs. Do not edit: edit the Markdown
// and run \`npm run sync:privacy\` (CI checks that this file is in sync).
export const PRIVACY_NOTICE_MARKDOWN = ${JSON.stringify(markdown)};
`;

if (process.argv.includes('--check')) {
  const current = existsSync(TARGET) ? readFileSync(TARGET, 'utf8') : '';
  if (current !== output) {
    console.error(`${TARGET} is out of date with ${SOURCE}: run npm run sync:privacy`);
    process.exit(1);
  }
  console.log('Privacy notice module in sync.');
} else {
  mkdirSync(dirname(TARGET), { recursive: true });
  writeFileSync(TARGET, output);
  console.log(`Wrote ${TARGET}`);
}
