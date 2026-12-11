// Keeps deploy/render/render.staging.yaml in step with the production render.yaml (P15, ADR-0015).
// Staging may differ only in: names (`-staging`), domains (`staging.`), plans, SENTRY_ENVIRONMENT
// and the header comment. Everything else (env vars, commands, health checks) must match.
// Usage: node scripts/check-render-blueprints.mjs   (exit 1 on drift)
import { readFileSync } from 'node:fs';

const body = (text) =>
  text
    .split('\n')
    .filter((line, i, lines) => i >= lines.findIndex((l) => !l.startsWith('#')))
    .join('\n');

const normalise = (text) =>
  body(text)
    .replaceAll('-staging', '')
    .replaceAll('staging.', '')
    .replace(/^(\s*plan:).*$/gm, '$1 <plan>')
    .replace(/(key: SENTRY_ENVIRONMENT\n\s*value:).*/g, '$1 <env>');

const production = normalise(readFileSync('render.yaml', 'utf8'));
const staging = normalise(readFileSync('deploy/render/render.staging.yaml', 'utf8'));

if (production !== staging) {
  const a = production.split('\n');
  const b = staging.split('\n');
  const line = a.findIndex((l, i) => l !== b[i]);
  console.error(`render.staging.yaml drifted from render.yaml at body line ${line + 1}:`);
  console.error(`  production: ${a[line]}\n  staging:    ${b[line]}`);
  process.exit(1);
}
console.log('Render blueprints in sync.');
