const listeners = new Set();

export function subscribeBackendReachability(listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function emitBackendReachability(reachable) {
  listeners.forEach((listener) => {
    try {
      listener(Boolean(reachable));
    } catch (error) {
      // Ignore listener errors so connectivity broadcasts stay resilient
    }
  });
}
