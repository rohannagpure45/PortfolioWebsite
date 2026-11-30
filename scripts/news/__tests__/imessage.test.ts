import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { assertHandle, decodeAttributedBody, parseTakes, readMessages, sendIMessage, toAppleNanos } from "../lib/imessage.mjs";

/** Minimal NSArchiver blob shaped like Messages' attributedBody. */
function attributedBody(text: string) {
  const utf8 = Buffer.from(text, "utf8");
  const len =
    utf8.length < 0x80
      ? Buffer.from([utf8.length])
      : Buffer.concat([Buffer.from([0x81]), Buffer.from([utf8.length & 0xff, utf8.length >> 8])]);
  return Buffer.concat([
    Buffer.from("040b73747265616d747970656481e803840140848484124e534174747269627574656453747269", "hex"),
    Buffer.from("NSString"),
    Buffer.from([0x01, 0x94, 0x84, 0x01, 0x2b]),
    len,
    utf8,
    Buffer.from([0x86, 0x84, 0x02, 0x69, 0x49]),
  ]).toString("hex");
}

describe("parseTakes", () => {
  it("reads '<n>: <take>' lines in common shapes", () => {
    const takes = parseTakes([
      { text: "2: Picks and shovels win the arms race.", ms: 0 },
      { text: "3 - Storage is the new HBM\n4) not sure yet\n[5]: Meta is late" },
      { text: "1. Short take here" },
    ]);
    expect(takes.map((t) => [t.n, t.take])).toEqual([
      [2, "Picks and shovels win the arms race."],
      [3, "Storage is the new HBM"],
      [4, "not sure yet"],
      [5, "Meta is late"],
      [1, "Short take here"],
    ]);
  });

  it("ignores chatter, years and digest lines", () => {
    expect(parseTakes([{ text: "2026: big year\nok cool\n[2] After Gobbling Up DRAM\n7:" }])).toEqual([]);
  });
});

describe("decodeAttributedBody", () => {
  it("decodes short and long strings", () => {
    expect(decodeAttributedBody(attributedBody("2: hello"))).toBe("2: hello");
    const long = `3: ${"x".repeat(300)} ✓`;
    expect(decodeAttributedBody(attributedBody(long))).toBe(long);
  });

  it("returns null for anything else", () => {
    expect(decodeAttributedBody(null)).toBeNull();
    expect(decodeAttributedBody(Buffer.from("nope").toString("hex"))).toBeNull();
  });
});

describe("sendIMessage", () => {
  it("passes the text and handle as argv, never inside the AppleScript", async () => {
    const calls: [string, string[]][] = [];
    const evil = '" & (do shell script "rm -rf ~") & "';
    await sendIMessage(evil, "+15551234567", { run: async (f, a) => void calls.push([f, a]) });
    const [file, args] = calls[0];
    expect(file).toBe("osascript");
    expect(args.slice(-2)).toEqual([evil, "+15551234567"]);
    expect(args.filter((a, i) => args[i - 1] === "-e").join("\n")).not.toContain("rm -rf");
  });

  it("rejects malformed handles", () => {
    expect(() => assertHandle("'; drop table")).toThrow(/DIGEST_IMESSAGE_TO/);
    expect(assertHandle("me@icloud.com")).toBe("me@icloud.com");
  });
});

const hasSqlite = (() => {
  try {
    execFileSync("sqlite3", ["-version"]);
    return true;
  } catch {
    return false;
  }
})();

describe.skipIf(!hasSqlite)("readMessages (against a throwaway chat.db)", () => {
  it("returns replies since the digest, decoding attributedBody and de-duplicating self-sent copies", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "chatdb-"));
    const db = path.join(dir, "chat.db");
    const t0 = Date.UTC(2026, 10, 30, 13, 0);
    const at = (minutes: number) => toAppleNanos(t0 + minutes * 60_000).toString();
    const sql = `
      CREATE TABLE message (ROWID INTEGER PRIMARY KEY, date INTEGER, is_from_me INTEGER, text TEXT, attributedBody BLOB);
      CREATE TABLE chat (ROWID INTEGER PRIMARY KEY, chat_identifier TEXT);
      CREATE TABLE chat_message_join (chat_id INTEGER, message_id INTEGER);
      INSERT INTO chat VALUES (1, '+15551234567'), (2, '+19998887777');
      INSERT INTO message VALUES
        (1, ${at(-60)}, 1, '1: too early', NULL),
        (2, ${at(5)}, 1, '2: Picks and shovels', NULL),
        (3, ${at(5)}, 0, '2: Picks and shovels', NULL),
        (4, ${at(9)}, 0, NULL, X'${attributedBody("3: from attributedBody")}'),
        (5, ${at(10)}, 0, '1: other chat', NULL);
      INSERT INTO chat_message_join VALUES (1,1),(1,2),(1,3),(1,4),(2,5);`;
    execFileSync("sqlite3", [db, sql]);
    try {
      const messages = await readMessages({ handle: "+15551234567", sinceMs: t0, dbPath: db });
      expect(messages.map((m) => m.text)).toEqual(["2: Picks and shovels", "3: from attributedBody"]);
      expect(parseTakes(messages).map((t) => t.n)).toEqual([2, 3]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("explains how to grant Full Disk Access when chat.db can't be opened", async () => {
    const run = async () => {
      throw new Error("Error: unable to open database file");
    };
    await expect(readMessages({ handle: "+15551234567", sinceMs: 0, run })).rejects.toThrow(/Full Disk Access/);
  });
});
