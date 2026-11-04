/**
 * A subscription credential has a hard rate limit over a rolling window, so a
 * handful of simultaneous users can lock everyone out. Requests queue instead
 * of failing: the caller waits a little longer, which the waiting screen
 * already accounts for.
 */
export class ConcurrencyLimiter {
  private active = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(private readonly limit: number) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    const release = await this.acquire();
    try {
      return await task();
    } finally {
      release();
    }
  }

  /**
   * For callers that stream: they hold the slot while they iterate, and release
   * it themselves. `run` is the shape to reach for everywhere else.
   */
  async acquire(): Promise<() => void> {
    if (this.active >= this.limit) {
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    }
    this.active += 1;

    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.active -= 1;
      this.waiting.shift()?.();
    };
  }

  get pending(): number {
    return this.waiting.length;
  }
}
