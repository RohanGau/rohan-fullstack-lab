// Register jest-dom on this app's own `expect`. `@testing-library/jest-dom/vitest` extends whichever
// `vitest` copy pnpm hoists next to jest-dom, which can be another app's version (no matchers here).
import type {} from '@testing-library/jest-dom/vitest';
import * as matchers from '@testing-library/jest-dom/matchers';
import { cleanup, configure } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, expect } from 'vitest';
import { resetViewport, installMatchMedia } from './viewport';
import { server } from './server';
import { removeFakeGoogle } from './fakeGoogle';

expect.extend(matchers);

// The first DataGrid screen of a file imports and renders cold, which took 3.4s on a CI VM. A
// passing wait returns at once, so the margin only delays failures (testTimeout is 15s).
configure({ asyncUtilTimeout: 10_000 });
installMatchMedia();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => {
  cleanup();
  removeFakeGoogle();
  resetViewport();
  window.localStorage.clear();
  server.resetHandlers();
});
afterAll(() => server.close());
