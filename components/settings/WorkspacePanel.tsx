"use client";

import { EngineSettings } from "./EngineSettings";
import { WorkspaceSettings } from "./WorkspaceSettings";

/** The Workspace section: the workspace's own settings, then each project's engines. */
export function WorkspacePanel() {
  return (
    <>
      <WorkspaceSettings />
      <EngineSettings />
    </>
  );
}
