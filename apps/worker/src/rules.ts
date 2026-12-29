import { type ActionContext, type Db, processNextEvent } from '@tilde/db';

/** Runs rules as events arrive. Returns a function that stops. */
export function startRules(
  { db, ...context }: Omit<ActionContext, 'agentId' | 'permissions'> & { db: Db },
  everyMs = 1000,
) {
  let stopped = false;
  let running: Promise<void> | undefined;
  const tick = () => {
    running ??= (async () => {
      while (!stopped && (await processNextEvent(db, context)));
    })()
      .catch((error: Error) => console.error(`Rules failed: ${error.name}`))
      .finally(() => (running = undefined));
  };
  const timer = setInterval(tick, everyMs);
  tick();
  return async () => {
    stopped = true;
    clearInterval(timer);
    await running;
  };
}
