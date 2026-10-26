import { useWorkspaceStore } from "@/lib/stores/useWorkspaceStore";

export type Density = "comfortable" | "compact";
export type DensitySurface = "matrix" | "tasks" | "general";

/** ui-ux §6: the prompt matrix and the task list default to compact; everything else to comfortable. */
const SURFACE_DEFAULT: Record<DensitySurface, Density> = { matrix: "compact", tasks: "compact", general: "comfortable" };

/** The stored preference is null until the operator chooses; a choice wins on every surface. */
export function effectiveDensity(stored: Density | null, surface: DensitySurface): Density {
  return stored ?? SURFACE_DEFAULT[surface];
}

export function useDensity(surface: DensitySurface): Density {
  return effectiveDensity(useWorkspaceStore((s) => s.density), surface);
}

/** Vertical rhythm per mode, as semantic spacing utilities (no literal pixel values). */
export const ROW_PAD: Record<Density, string> = { compact: "py-1.5", comfortable: "py-3" };
