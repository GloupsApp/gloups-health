import { describe, expect, it } from 'bun:test';
import { ConcurrencyLimiter } from './concurrency';

const defer = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

describe('ConcurrencyLimiter', () => {
  it('runs tasks up to the limit at once', async () => {
    const limiter = new ConcurrencyLimiter(2);
    const first = defer();
    const second = defer();
    let started = 0;

    const a = limiter.run(async () => {
      started += 1;
      await first.promise;
    });
    const b = limiter.run(async () => {
      started += 1;
      await second.promise;
    });

    await Promise.resolve();
    expect(started).toBe(2);

    first.resolve();
    second.resolve();
    await Promise.all([a, b]);
  });

  it('queues the extra task until a slot frees up', async () => {
    const limiter = new ConcurrencyLimiter(1);
    const first = defer();
    let secondStarted = false;

    const a = limiter.run(async () => {
      await first.promise;
    });
    const b = limiter.run(async () => {
      secondStarted = true;
    });

    await Promise.resolve();
    expect(secondStarted).toBe(false);
    expect(limiter.pending).toBe(1);

    first.resolve();
    await Promise.all([a, b]);
    expect(secondStarted).toBe(true);
  });

  it('frees the slot even when the task throws', async () => {
    const limiter = new ConcurrencyLimiter(1);

    await limiter
      .run(async () => {
        throw new Error('boom');
      })
      .then(
        () => {
          throw new Error('Expected the task to reject');
        },
        (error: unknown) => expect(error).toEqual(new Error('boom')),
      );

    expect(await limiter.run(async () => 'ok')).toBe('ok');
  });
});

describe('ConcurrencyLimiter.acquire', () => {
  it('holds the slot until the caller releases it', async () => {
    const limiter = new ConcurrencyLimiter(1);
    const release = await limiter.acquire();

    let ran = false;
    const queued = limiter.run(async () => {
      ran = true;
    });

    await Promise.resolve();
    expect(ran).toBe(false);

    release();
    await queued;
    expect(ran).toBe(true);
  });

  it('ignores a double release', async () => {
    const limiter = new ConcurrencyLimiter(1);
    const release = await limiter.acquire();
    release();
    release();

    expect(await limiter.run(async () => 'ok')).toBe('ok');
  });
});
