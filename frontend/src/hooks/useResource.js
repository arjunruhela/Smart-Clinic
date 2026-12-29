import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';

/**
 * Fetches an API path and keeps the previous data visible while refreshing.
 * Pass `tick` to refetch when realtime events arrive; call `reload()` after mutations.
 */
export function useResource(path, { tick = 0, enabled = true } = {}) {
  const [state, setState] = useState({
    path: null, data: null, meta: null, loading: false, refreshing: false, error: null,
  });
  const [nonce, setNonce] = useState(0);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  const setData = useCallback((updater) => {
    setState((s) => ({ ...s, data: typeof updater === 'function' ? updater(s.data) : updater }));
  }, []);

  useEffect(() => {
    if (!enabled || !path) {
      setState({ path: null, data: null, meta: null, loading: false, refreshing: false, error: null });
      return undefined;
    }
    const controller = new AbortController();
    let alive = true;
    setState((s) => {
      const same = s.path === path;
      return {
        path,
        data: same ? s.data : null,
        meta: same ? s.meta : null,
        loading: !same || s.data == null,
        refreshing: same && s.data != null,
        error: null,
      };
    });
    api(path, { signal: controller.signal })
      .then(({ data, meta }) => {
        if (alive) setState({ path, data, meta, loading: false, refreshing: false, error: null });
      })
      .catch((error) => {
        if (alive && error?.name !== 'AbortError') {
          setState((s) => ({ ...s, path, loading: false, refreshing: false, error: error.message || 'Something went wrong' }));
        }
      });
    return () => {
      alive = false;
      controller.abort();
    };
  }, [path, tick, nonce, enabled]);

  const current = state.path === path
    ? state
    : { path, data: null, meta: null, loading: Boolean(enabled && path), refreshing: false, error: null };

  return {
    data: current.data,
    meta: current.meta,
    loading: current.loading,
    refreshing: current.refreshing,
    error: current.error,
    reload,
    setData,
  };
}

/** Debounces a rapidly changing value (search boxes). */
export function useDebounced(value, delay = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

/** Ticks every `intervalMs`; used as a polling fallback for live screens. */
export function useIntervalTick(intervalMs) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((t) => t + 1), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return tick;
}

/** Ticking clock for elapsed timers. */
export function useNow(intervalMs = 1000, enabled = true) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs, enabled]);
  return now;
}
