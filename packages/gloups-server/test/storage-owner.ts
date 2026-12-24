import { afterAll } from 'bun:test';
import { constants } from 'node:os';
import { openLocalStorage } from './local-storage.ts';

/*
 * Every workerd of a local deploy reaches the databases through the oldest one
 * running over their folder. A deploy opens one for each database it migrates,
 * and stops it once done: whoever was asking through it then loses the
 * connection. This one is the oldest from before the first deploy until after
 * the last, so nobody asks through one that stops.
 */
const owner = openLocalStorage('storage-owner');
const stop = () => owner.then(({ dispose }) => dispose());
afterAll(stop);

// A run stopped halfway skips `afterAll`, and its workerd would live on.
for (const signal of ['SIGHUP', 'SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void stop().finally(() => process.exit(128 + constants.signals[signal])));
}

await owner;
