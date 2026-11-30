import { EventEmitter } from "node:events";
import fs from "node:fs";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { ClaudeRunError, DEFAULT_MODEL, claudeArgs, parseClaudeOutput, runClaude } from "../lib/claude.mjs";

describe("claudeArgs", () => {
  const args = claudeArgs({ system: "SYS", schema: { type: "object" } });
  const flag = (name: string) => args[args.indexOf(name) + 1];

  it("runs headless with structured output on the default model", () => {
    expect(args[0]).toBe("-p");
    expect(flag("--output-format")).toBe("json");
    expect(flag("--json-schema")).toBe('{"type":"object"}');
    expect(flag("--system-prompt")).toBe("SYS");
    expect(flag("--model")).toBe(DEFAULT_MODEL);
    expect(DEFAULT_MODEL).toBe("claude-opus-5-5");
  });

  it("sandboxes the run: no tools, settings, MCP, slash commands or saved session", () => {
    expect(flag("--tools")).toBe("");
    expect(flag("--setting-sources")).toBe("");
    expect(args).toEqual(expect.arrayContaining(["--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence"]));
  });
});

describe("parseClaudeOutput", () => {
  it("prefers structured_output", () => {
    const out = parseClaudeOutput(JSON.stringify({ is_error: false, structured_output: { a: 1 }, result: "ignored", duration_ms: 5 }));
    expect(out.output).toEqual({ a: 1 });
    expect(out.meta.durationMs).toBe(5);
  });

  it("falls back to JSON in result, with or without a code fence", () => {
    expect(parseClaudeOutput(JSON.stringify({ result: '{"a":2}' })).output).toEqual({ a: 2 });
    expect(parseClaudeOutput(JSON.stringify({ result: '```json\n{"a":3}\n```' })).output).toEqual({ a: 3 });
  });

  it("explains auth failures", () => {
    const stdout = JSON.stringify({ is_error: true, result: "Failed to authenticate: OAuth session expired and could not be refreshed" });
    expect(() => parseClaudeOutput(stdout)).toThrow(/claude auth login/);
  });

  it("rejects non-JSON output", () => {
    expect(() => parseClaudeOutput("boom")).toThrow(ClaudeRunError);
    expect(() => parseClaudeOutput(JSON.stringify({ result: "plain words" }))).toThrow(/not JSON/);
  });
});

function fakeSpawn(stdout: string, seen: { args?: string[]; cwd?: string; stdin?: string }, { hang = false } = {}) {
  return ((_bin: string, args: string[], opts: { cwd: string }) => {
    seen.args = args;
    seen.cwd = opts.cwd;
    const child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      stdin: new PassThrough(),
      kill: () => child.emit("close", null),
    });
    let input = "";
    child.stdin.on("data", (d) => (input += d));
    child.stdin.on("end", () => {
      seen.stdin = input;
      if (hang) return;
      child.stdout.end(stdout);
      setImmediate(() => child.emit("close", 0));
    });
    return child;
  }) as never;
}

describe("runClaude", () => {
  it("sends the prompt on stdin from a throwaway directory and removes it", async () => {
    const seen: { args?: string[]; cwd?: string; stdin?: string } = {};
    const res = await runClaude({
      system: "S",
      prompt: "P".repeat(200_000),
      schema: {},
      spawnImpl: fakeSpawn(JSON.stringify({ structured_output: { ok: true } }), seen),
    });
    expect(res.output).toEqual({ ok: true });
    expect(seen.stdin).toHaveLength(200_000);
    expect(seen.cwd).toMatch(/news-draft-/);
    expect(fs.existsSync(seen.cwd!)).toBe(false);
  });

  it("times out", async () => {
    const seen = {};
    await expect(
      runClaude({ system: "S", prompt: "P", schema: {}, timeoutMs: 20, spawnImpl: fakeSpawn("", seen, { hang: true }) }),
    ).rejects.toThrow(/timed out/);
  });
});
