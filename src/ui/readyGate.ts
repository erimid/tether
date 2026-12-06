// A gate that opens once a promise settles, whether it succeeds or fails.
// The title screen uses it to hold "Click to start" until the replica model
// has loaded (or failed to: then the capsule stands in and play still goes ahead).

export interface ReadyGate {
  /** True once the promise has settled (either way). */
  readonly ready: boolean;
  /** Runs `cb` once the gate opens: at once if it already has. */
  onReady(cb: () => void): void;
}

export function createReadyGate(p: Promise<unknown> | undefined): ReadyGate {
  // nothing to wait for: open from the start
  let ready = !p;
  const waiting: (() => void)[] = [];
  const open = (): void => {
    if (ready) return;
    ready = true;
    for (const cb of waiting.splice(0)) cb();
  };
  p?.then(open, open);
  return {
    get ready() {
      return ready;
    },
    onReady(cb) {
      if (ready) cb();
      else waiting.push(cb);
    },
  };
}
