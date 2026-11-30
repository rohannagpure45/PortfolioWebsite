// Run a single prompt through headless Claude Code (`claude -p`) on the
// user's own Claude plan: no API key and no per-call billing. The run is
// sandboxed for drafting: no tools, no MCP servers, no settings/hooks, no
// slash commands, no saved session, and a throwaway working directory so no
// project CLAUDE.md is picked up.

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const DEFAULT_MODEL = "claude-opus-5-5";

export class ClaudeRunError extends Error {}

/**
 * @param {{system: string, schema: object, model?: string, effort?: string}} opts
 */
export function claudeArgs({ system, schema, model = process.env.NEWS_CLAUDE_MODEL || DEFAULT_MODEL, effort = "high" }) {
  return [
    "-p",
    "--output-format",
    "json",
    "--json-schema",
    JSON.stringify(schema),
    "--system-prompt",
    system,
    "--tools",
    "",
    "--setting-sources",
    "",
    "--strict-mcp-config",
    "--disable-slash-commands",
    "--no-session-persistence",
    "--model",
    model,
    "--effort",
    effort,
  ];
}

/**
 * Pull the structured result out of `claude -p --output-format json` output.
 * @param {string} stdout
 */
export function parseClaudeOutput(stdout) {
  let envelope;
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new ClaudeRunError(`claude -p did not return JSON: ${stdout.slice(0, 300)}`);
  }
  if (envelope.is_error) {
    const message = String(envelope.result ?? envelope.subtype ?? "unknown error");
    const hint = /authenticat|log ?in|OAuth/i.test(message) ? " Run `claude auth login` once in a terminal, then retry." : "";
    throw new ClaudeRunError(`claude -p failed: ${message}.${hint}`);
  }
  let output = envelope.structured_output;
  if (output == null && typeof envelope.result === "string") {
    const text = envelope.result.trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
    try {
      output = JSON.parse(text);
    } catch {
      throw new ClaudeRunError(`claude -p result was not JSON: ${text.slice(0, 300)}`);
    }
  }
  if (output == null || typeof output !== "object") throw new ClaudeRunError("claude -p returned no structured output");
  return {
    output,
    meta: {
      durationMs: envelope.duration_ms ?? null,
      costUsd: envelope.total_cost_usd ?? null,
      model: Object.keys(envelope.modelUsage ?? {})[0] ?? null,
    },
  };
}

/**
 * @param {{system: string, prompt: string, schema: object, model?: string, effort?: string, timeoutMs?: number, bin?: string, spawnImpl?: typeof spawn}} opts
 * @returns {Promise<{output: any, meta: {durationMs: number | null, costUsd: number | null, model: string | null}}>}
 */
export async function runClaude({ system, prompt, schema, model, effort, timeoutMs = 15 * 60 * 1000, bin = "claude", spawnImpl = spawn }) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "news-draft-"));
  try {
    const stdout = await new Promise((resolve, reject) => {
      const child = spawnImpl(bin, claudeArgs({ system, schema, model, effort }), {
        cwd,
        stdio: ["pipe", "pipe", "pipe"],
      });
      let out = "";
      let err = "";
      const timer = setTimeout(() => {
        // Settle first: killing the child fires "close", which would otherwise win.
        reject(new ClaudeRunError(`claude -p timed out after ${Math.round(timeoutMs / 1000)}s`));
        child.kill("SIGTERM");
      }, timeoutMs);
      child.stdout?.on("data", (d) => (out += d));
      child.stderr?.on("data", (d) => (err += d));
      child.on("error", (e) => {
        clearTimeout(timer);
        reject(
          new ClaudeRunError(
            /** @type {NodeJS.ErrnoException} */ (e).code === "ENOENT" ? "The `claude` CLI is not installed or not on PATH." : e.message,
          ),
        );
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        // claude -p exits non-zero on errors but still prints the JSON envelope.
        if (out.trim()) resolve(out);
        else reject(new ClaudeRunError(`claude -p exited ${code}: ${err.slice(0, 300)}`));
      });
      child.stdin?.end(prompt);
    });
    return parseClaudeOutput(/** @type {string} */ (stdout));
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
}
