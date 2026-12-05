// Balance simulation (`npm run sim`). Kept apart from the rule tests because it
// plays thousands of whole runs and takes a while.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: ['tests/sim/**/*.sim.ts'], testTimeout: 600_000 },
});
