// iMessage delivery for the digest, and reading the user's "<n>: <take>"
// replies back out of the local Messages database. macOS only.
//
// Sending uses AppleScript (Messages must be signed in to iMessage).
// Reading needs Full Disk Access for whatever runs this script (Terminal,
// iTerm, or launchd's node), because ~/Library/Messages/chat.db is protected.

import { execFile } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { DIGEST_HEADER } from "./digest.mjs";

const execFileAsync = promisify(execFile);

export const CHAT_DB = path.join(os.homedir(), "Library/Messages/chat.db");
const APPLE_EPOCH_MS = Date.UTC(2001, 0, 1);

/** @param {string} handle */
export function assertHandle(handle) {
  const phone = /^\+?[0-9]{7,15}$/;
  const email = /^[^\s@'"\\]+@[^\s@'"\\]+\.[^\s@'"\\]+$/;
  if (!phone.test(handle) && !email.test(handle)) {
    throw new Error(`DIGEST_IMESSAGE_TO must be a phone number like +15551234567 or an Apple ID email, got "${handle}"`);
  }
  return handle;
}

// The message and recipient go in as argv, never spliced into the script.
const SEND_SCRIPT = [
  "on run argv",
  'tell application "Messages"',
  "set svc to 1st account whose service type = iMessage",
  "send (item 1 of argv) to participant (item 2 of argv) of svc",
  "end tell",
  "end run",
];

/**
 * @param {string} text
 * @param {string} handle
 * @param {{run?: (file: string, args: string[]) => Promise<unknown>}} [deps]
 */
export async function sendIMessage(text, handle, deps = {}) {
  const run = deps.run ?? ((file, args) => execFileAsync(file, args));
  const args = [...SEND_SCRIPT.flatMap((line) => ["-e", line]), text, assertHandle(handle)];
  await run("osascript", args);
}

/** Unix ms -> Messages' date column (nanoseconds since 2001-01-01). @param {number} ms */
export function toAppleNanos(ms) {
  return BigInt(Math.floor(ms - APPLE_EPOCH_MS)) * 1_000_000n;
}

/**
 * Recent macOS versions often leave message.text NULL and store the text in
 * attributedBody, an NSArchiver "streamtyped" NSAttributedString. The string
 * follows the first "NSString" class marker as a length-prefixed UTF-8 run.
 * @param {string | null | undefined} hex
 */
export function decodeAttributedBody(hex) {
  if (!hex) return null;
  const buf = Buffer.from(hex, "hex");
  const marker = buf.indexOf("NSString");
  if (marker < 0) return null;
  let i = buf.indexOf(0x2b, marker); // '+' precedes the length
  if (i < 0) return null;
  i += 1;
  let length = buf[i];
  i += 1;
  if (length === 0x81) {
    length = buf.readUInt16LE(i);
    i += 2;
  } else if (length === 0x82) {
    length = buf.readUInt32LE(i);
    i += 4;
  }
  if (i + length > buf.length) return null;
  return buf.subarray(i, i + length).toString("utf8");
}

/**
 * @typedef {{id: number, ms: number, fromMe: number, text: string | null, body: string | null}} MessageRow
 */

/**
 * Messages in the 1:1 chat with `handle` (texting yourself lands there)
 * since `sinceMs`. Uses the sqlite3 CLI that ships with macOS, read-only.
 * @param {{handle: string, sinceMs: number, dbPath?: string, run?: (file: string, args: string[]) => Promise<{stdout: string}>}} opts
 * @returns {Promise<{ms: number, text: string}[]>}
 */
export async function readMessages({ handle, sinceMs, dbPath = CHAT_DB, run }) {
  const exec = run ?? ((file, args) => execFileAsync(file, args, { maxBuffer: 32 * 1024 * 1024 }));
  const quoted = `'${assertHandle(handle).replace(/'/g, "''")}'`;
  const sql = `
    SELECT m.ROWID AS id, m.date / 1000000 AS appleMs, m.is_from_me AS fromMe, m.text AS text, hex(m.attributedBody) AS body
    FROM message m
    JOIN chat_message_join cmj ON cmj.message_id = m.ROWID
    JOIN chat c ON c.ROWID = cmj.chat_id
    WHERE c.chat_identifier = ${quoted} AND m.date > ${toAppleNanos(sinceMs)}
    ORDER BY m.date ASC;`;
  let stdout;
  try {
    ({ stdout } = await exec("sqlite3", ["-readonly", "-json", dbPath, sql]));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/authorization denied|unable to open/i.test(msg)) {
      throw new Error(
        `Can't read ${dbPath}. Give Full Disk Access to the app running this script (System Settings > Privacy & Security > Full Disk Access).`,
      );
    }
    throw err;
  }
  const rows = stdout.trim() ? JSON.parse(stdout) : [];
  const seen = new Set();
  const out = [];
  for (const r of rows) {
    const text = (r.text ?? decodeAttributedBody(r.body) ?? "").trim();
    if (!text) continue;
    // Texting yourself stores a sent and a received copy of each message.
    const key = `${Math.round(r.appleMs / 2000)}|${text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ms: Number(r.appleMs) + APPLE_EPOCH_MS, text });
  }
  return out;
}

/**
 * Pull "<n>: <take>" lines out of reply messages. Accepts "2: take",
 * "2 - take", "2) take", "[2]: take"; a separator is required so digest
 * lines ("[2] Title") never count. The digest message itself is skipped.
 * @param {{text: string, ms?: number}[]} messages
 * @returns {{n: number, take: string, at: string}[]}
 */
export function parseTakes(messages) {
  const takes = [];
  const line = /^\s*(?:\[(\d{1,2})\]|(\d{1,2}))\s*[:\-–—.)]\s*(\S.*)$/;
  for (const m of messages) {
    if (m.text.startsWith(DIGEST_HEADER)) continue;
    for (const raw of m.text.split(/\r?\n/)) {
      const match = raw.match(line);
      if (!match) continue;
      const take = match[3].trim();
      if (take.length < 3) continue;
      takes.push({ n: Number(match[1] ?? match[2]), take, at: new Date(m.ms ?? Date.now()).toISOString() });
    }
  }
  return takes;
}
