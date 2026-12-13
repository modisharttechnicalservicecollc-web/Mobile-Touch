import { useState } from "react";

export function useRememberedTab<T extends string>(
  storageKey: string,
  defaultTab: T,
  allowedKeys?: readonly T[]
): [T, (next: T) => void] {
  const [tab, setTab] = useState<T>(() => {
    try {
      const saved = sessionStorage.getItem(storageKey) as T | null;
      if (saved && (!allowedKeys || allowedKeys.includes(saved))) {
        return saved;
      }
    } catch {
      // Ignore storage errors
    }
    return defaultTab;
  });

  const updateTab = (next: T) => {
    setTab(next);
    try {
      sessionStorage.setItem(storageKey, next);
    } catch {
      // Ignore storage errors
    }
  };

  return [tab, updateTab];
}
