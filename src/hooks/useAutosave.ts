import { useCallback, useEffect, useRef, useState } from 'react';

export type SaveStatus = 'saved' | 'dirty' | 'saving' | 'error';

export function useAutosave<T>(
  value: T | null,
  onSave: (val: T) => Promise<void>,
  delayMs = 1200,
) {
  const [status, setStatus] = useState<SaveStatus>('saved');
  const [error, setError] = useState<string | null>(null);
  const lastSavedRef = useRef<string>('');
  const initializedRef = useRef(false);
  const valueRef = useRef<T | null>(value);
  valueRef.current = value;
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;

  const markBaseline = useCallback((val: T) => {
    try {
      lastSavedRef.current = JSON.stringify(val);
    } catch {
      lastSavedRef.current = String(Date.now());
    }
    initializedRef.current = true;
    setStatus('saved');
    setError(null);
  }, []);

  const saveNow = useCallback(async () => {
    const current = valueRef.current;
    if (!current) return;
    setStatus('saving');
    setError(null);
    try {
      await onSaveRef.current(current);
      try {
        lastSavedRef.current = JSON.stringify(current);
      } catch {
        // ignore
      }
      setStatus('saved');
    } catch (err) {
      setStatus('error');
      setError(err instanceof Error ? err.message : 'Failed to save changes.');
    }
  }, []);

  useEffect(() => {
    if (!value || !initializedRef.current) return;
    let serialized = '';
    try {
      serialized = JSON.stringify(value);
    } catch {
      return;
    }
    if (serialized === lastSavedRef.current) {
      return;
    }
    setStatus('dirty');
    const timer = window.setTimeout(() => {
      void saveNow();
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs, saveNow]);

  return { status, error, saveNow, markBaseline };
}
