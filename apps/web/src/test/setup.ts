// Register jest-dom on this app's own `expect`. `@testing-library/jest-dom/vitest` extends whichever
// `vitest` copy pnpm hoists next to jest-dom, which can be another app's version (no matchers here).
import type {} from '@testing-library/jest-dom/vitest';
import * as matchers from '@testing-library/jest-dom/matchers';
import { cleanup } from '@testing-library/react';
import { afterEach, expect } from 'vitest';

expect.extend(matchers);

afterEach(() => {
  cleanup();
});
