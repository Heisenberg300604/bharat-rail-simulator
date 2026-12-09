// React hook for "load a model once it is near" (Train.jsx, Station.jsx; CDN budget).
// `compute()` returns the model keys needed right now; it reads the mutable `game` object,
// so it is called on mount, whenever `deps` change, and then by a ~1 s timer (never per frame).
// Returns the sorted, comma-joined union of every key it has returned since this component
// mounted (sticky: the set only grows). React state changes only when the set grows.
// StrictMode-safe: the union is idempotent, and a remount starts again from what is near
// (the model loader's cache makes requesting a model again free).
import { useEffect, useMemo, useRef, useState } from 'react';
import { unionKeys } from './modelNeeds.js';

const CHECK_MS = 1000;

export function useStickyKeys(compute, deps) {
  const computeRef = useRef(compute);
  computeRef.current = compute;
  const now = useMemo(() => unionKeys(compute()), deps); // eslint-disable-line react-hooks/exhaustive-deps
  const [later, setLater] = useState(''); // keys the timer found
  const sticky = useRef('');
  sticky.current = unionKeys(sticky.current, now, later);
  useEffect(() => {
    const id = setInterval(() => {
      const keys = computeRef.current();
      if (unionKeys(sticky.current, keys) !== sticky.current) setLater((prev) => unionKeys(prev, keys));
    }, CHECK_MS);
    return () => clearInterval(id);
  }, []);
  return sticky.current;
}
