import http from 'node:http';
import type { Express } from 'express';
import { afterAll, beforeAll } from 'vitest';
import { createApp } from '../../src/app';
import { resolveRuntimeConfig } from '../../src/config/runtime';

/** Builds the real application (full middleware stack), not a hand-rolled copy. */
export function buildTestApp(env: NodeJS.ProcessEnv = process.env): Express {
  return createApp(resolveRuntimeConfig(env), env);
}

/**
 * The real application on one server per test file, listening on 127.0.0.1 from beforeAll to
 * afterAll. Pass it to `request()`: supertest reuses a listening server and leaves it open.
 * Given a bare app, supertest would instead listen per request on every interface (`::`) and
 * connect to 127.0.0.1; on macOS that port number can also belong to another process's
 * 127.0.0.1 listener, which then answers the request (stray 401/405 responses).
 */
export function serveTestApp(env: NodeJS.ProcessEnv = process.env): http.Server {
  const server = http.createServer(buildTestApp(env));
  beforeAll(() => new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve)));
  afterAll(
    () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      })
  );
  return server;
}
