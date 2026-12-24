import { useCallback, useRef, useState } from 'react';

export interface UndoRedoApi<T> {
  state: T;
  set: (updater: T | ((prev: T) => T), options?: { skipHistory?: boolean }) => void;
  reset: (initial: T) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  commitSnapshot: (snapshot?: T) => void;
}

export function useUndoRedo<T>(initialValue: T, maxHistory = 60): UndoRedoApi<T> {
  const [state, setState] = useState<T>(initialValue);
  const pastRef = useRef<T[]>([]);
  const futureRef = useRef<T[]>([]);
  const stateRef = useRef<T>(initialValue);
  stateRef.current = state;

  const [historyMeta, setHistoryMeta] = useState({ canUndo: false, canRedo: false });

  const syncMeta = useCallback(() => {
    setHistoryMeta({
      canUndo: pastRef.current.length > 0,
      canRedo: futureRef.current.length > 0,
    });
  }, []);

  const pushPast = useCallback(
    (snapshot: T) => {
      pastRef.current.push(structuredClone(snapshot));
      if (pastRef.current.length > maxHistory) {
        pastRef.current.shift();
      }
      futureRef.current = [];
      syncMeta();
    },
    [maxHistory, syncMeta],
  );

  const commitSnapshot = useCallback(
    (snapshot?: T) => {
      pushPast(snapshot ?? stateRef.current);
    },
    [pushPast],
  );

  const set = useCallback(
    (updater: T | ((prev: T) => T), options?: { skipHistory?: boolean }) => {
      setState((prev) => {
        const next = typeof updater === 'function' ? (updater as (p: T) => T)(prev) : updater;
        if (next === prev) return prev;
        if (!options?.skipHistory) {
          pushPast(prev);
        }
        stateRef.current = next;
        return next;
      });
    },
    [pushPast],
  );

  const undo = useCallback(() => {
    const previous = pastRef.current.pop();
    if (previous === undefined) return;
    futureRef.current.push(structuredClone(stateRef.current));
    stateRef.current = previous;
    setState(previous);
    syncMeta();
  }, [syncMeta]);

  const redo = useCallback(() => {
    const next = futureRef.current.pop();
    if (next === undefined) return;
    pastRef.current.push(structuredClone(stateRef.current));
    stateRef.current = next;
    setState(next);
    syncMeta();
  }, [syncMeta]);

  const reset = useCallback(
    (initial: T) => {
      pastRef.current = [];
      futureRef.current = [];
      stateRef.current = initial;
      setState(initial);
      syncMeta();
    },
    [syncMeta],
  );

  return {
    state,
    set,
    reset,
    undo,
    redo,
    canUndo: historyMeta.canUndo,
    canRedo: historyMeta.canRedo,
    commitSnapshot,
  };
}
