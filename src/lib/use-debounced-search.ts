import { useCallback, useEffect, useRef, useState } from 'react';

export function useDebouncedSearch(
  committedValue: string,
  immediate: boolean,
  onCommit: (next: string) => void,
  delayMs = 250,
) {
  const [value, setValue] = useState(committedValue);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const commitRef = useRef(onCommit);
  commitRef.current = onCommit;

  const cancel = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    cancel();
    setValue(committedValue);
  }, [committedValue, cancel]);

  useEffect(() => cancel, [cancel]);

  const onChange = useCallback(
    (next: string) => {
      setValue(next);
      cancel();
      if (immediate || next === '') {
        commitRef.current(next);
        return;
      }
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        commitRef.current(next);
      }, delayMs);
    },
    [immediate, delayMs, cancel],
  );

  return [value, onChange] as const;
}

