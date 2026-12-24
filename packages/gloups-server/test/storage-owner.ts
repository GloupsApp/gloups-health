import { afterAll } from 'bun:test';
import { openLocalStorage } from './local-storage.ts';

/*
 * Every workerd of a local deploy reaches the databases through the oldest one
 * running over their folder. A deploy opens one for each database it migrates,
 * and stops it once done: whoever was asking through it then loses the
 * connection. This one is the oldest from before the first deploy until after
 * the last, so nobody asks through one that stops.
 */
const owner = await openLocalStorage('storage-owner');
afterAll(owner.dispose);
