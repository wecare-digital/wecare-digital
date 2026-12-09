/**
 * FIFO admission for the public blog build client. Pace request starts separately
 * from concurrent work: two very fast requests can otherwise consume an
 * unbounded number of requests per second. A 429 also pauses queued work.
 */
type GateOptions = {
  maxInFlight: number;
  minIntervalMs: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
};

export function createPacedRequestGate ({
  maxInFlight,
  minIntervalMs,
  now = () => performance.now(),
  sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)),
}: GateOptions) {
  let active = 0;
  let nextStart = 0;
  let tail = Promise.resolve();
  let wakeCapacity: (() => void) | undefined;

  async function run<T> (operation: () => Promise<T>): Promise<T> {
    const previous = tail;
    let admitNext!: () => void;
    tail = new Promise<void>(resolve => { admitNext = resolve; });
    let started = false;
    try {
      await previous;
      let pending: Promise<T>;
      try {
        // Only the head of the FIFO may wait for capacity. A newcomer cannot
        // steal a slot promised to an existing waiter.
        while (active >= maxInFlight) {
          await new Promise<void>(resolve => { wakeCapacity = resolve; });
        }
        // Recheck the clock after every wait: a concurrent response can extend
        // the cooldown, and a delayed timer must never cause catch-up bursts.
        for (;;) {
          const remaining = nextStart - now();
          if (remaining <= 0) break;
          await sleep(Math.ceil(remaining));
        }
        active += 1;
        started = true;
        nextStart = now() + minIntervalMs;
        pending = operation();
      } finally {
        admitNext();
      }
      return await pending;
    } finally {
      if (started) {
        active -= 1;
        const wake = wakeCapacity;
        wakeCapacity = undefined;
        wake?.();
      }
    }
  }

  return {
    run,
    defer (ms: number) {
      nextStart = Math.max(nextStart, now() + ms);
    },
  };
}

/** Retry-After accepts delay-seconds or an HTTP-date. Null means absent/invalid. */
export function retryAfterMs (value: string | null, now = Date.now()): number | null {
  if (value === null || !value.trim()) return null;
  const header = value.trim();
  const delay = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - now;
  return Number.isFinite(delay) ? Math.max(0, delay) : null;
}
