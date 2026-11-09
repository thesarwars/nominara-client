"use server";

import type { ApiResult, CommandEntityIndex, CommandExecuteBody, CommandExecuted } from "./contract";
import { client, idempotencyKey, settle } from "./transport";

/** STORY-085 AC3: the bounded entity index (projects, competitors, prompts, tool runs), read once per session. Free; no audit row. */
export async function getCommandEntities(): Promise<ApiResult<CommandEntityIndex>> {
  return settle((await client()).GET("/v1/command/entities"));
}

/**
 * STORY-085 (decisions 78c, 79): execute a parse. Needs the single-use parse id and, for a priced action, the exact figure the
 * operator confirmed (`X-Nominara-Confirmed-Credits`); a free action sends none. A changed price is a 409 `price_changed`
 * carrying `details.recomputed`, and the parse id is still good then: it is spent only by an execution that proceeds.
 */
export async function executeCommand(body: CommandExecuteBody, confirmedCredits: number | null): Promise<ApiResult<CommandExecuted>> {
  const key = idempotencyKey("command-execute");
  const headers: Record<string, string> = { "Idempotency-Key": key };
  if (confirmedCredits !== null && confirmedCredits > 0) headers["X-Nominara-Confirmed-Credits"] = String(confirmedCredits);
  return settle((await client()).POST("/v1/command/execute", { body, params: { header: headers as { "Idempotency-Key": string } } }));
}
