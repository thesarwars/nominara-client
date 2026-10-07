import { createJSONStorage } from "zustand/middleware";

/** localStorage that degrades to memory when storage is unavailable. */
export const safeStorage = createJSONStorage(() => {
  try {
    const k = "__n_probe";
    window.localStorage.setItem(k, "1");
    window.localStorage.removeItem(k);
    return window.localStorage;
  } catch {
    const mem = new Map<string, string>();
    return {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k),
    };
  }
});
