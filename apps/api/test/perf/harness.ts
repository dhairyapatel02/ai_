import { spawn, type ChildProcess } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { join } from 'node:path';

import { startJwksServer, type JwksServer } from '../utils/auth';

/** Starts the built API (`dist/main`) against the configured database with a local test JWKS. */
export async function startApi(
  port: number,
  logFile: string,
  env: Record<string, string> = {},
): Promise<{ api: ChildProcess; jwks: JwksServer; stop: () => Promise<void> }> {
  const jwks = await startJwksServer();
  const log = createWriteStream(logFile);
  const api = spawn('node', ['dist/main'], {
    cwd: join(__dirname, '../..'),
    env: {
      ...process.env,
      API_PORT: String(port),
      AUTH_JWKS_URL: jwks.url,
      RATE_LIMIT_DEFAULT_PER_MINUTE: '1000000',
      RUN_WORKER_IN_API: 'false',
      LOG_LEVEL: 'info',
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  api.stdout?.pipe(log);
  api.stderr?.pipe(log);
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) break;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return {
    api,
    jwks,
    stop: async () => {
      api.kill('SIGTERM');
      await jwks.close();
    },
  };
}
