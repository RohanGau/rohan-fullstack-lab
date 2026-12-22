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

// Lazy-loaded DataGrid routes can take >1s to cold-transform under parallel workers / CI VMs.
configure({ asyncUtilTimeout: 3000 });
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
