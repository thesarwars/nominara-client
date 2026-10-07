"use client";

import { create } from "zustand";

export const useCommandBar = create<{ open: boolean; setOpen: (o: boolean) => void; toggle: () => void }>()((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
  toggle: () => set((s) => ({ open: !s.open })),
}));
