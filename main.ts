// boost-x-daily-20261210-2000 entry program (Node 22, no dependencies).
//
// The scored artefact is a set of four public X posts. Each one quotes a
// different @makefunai pool post and carries its own wording, a make.fun
// reference, the @makefunai tag and one play code. This program does not
// judge those posts. Its narrower job is to hand the grader a clean list
// of their addresses: read POSTS.json beside this file, audit every
// address in it, then copy the file unchanged into the output folder.
//
// Why audit at all if the copy is verbatim? A malformed list fails late,
// at the house gate, with the whole entry refused. Catching a duplicated
// status id, a second account, a query string or a placeholder here turns
// that silent refusal into a loud local error while there is still time
// to fix the list. The audit never rewrites the file, so what is checked
// is exactly what is delivered.
//
// Run it the way the grader does:
//   mkdir -p out && MAKEFUN_BOT_DIR=. MAKEFUN_OUTPUT_DIR=out node main.ts
//
// Determinism: the only input is POSTS.json. No clock, no network, no
// randomness and no environment beyond the two directory variables, so
// repeated runs produce byte-identical output and the same summary line.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const sourceDir = process.env.MAKEFUN_BOT_DIR ?? "/bot";
const targetDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

const LIST_NAME = "POSTS.json";
const MAX_ENTRIES = 4;
const MAX_LIST_BYTES = 16384;
const HANDLE_SHAPE = /^[A-Za-z0-9_]{1,15}$/;
const STATUS_SHAPE = /^[0-9]{5,25}$/;
const KNOWN_HOSTS = new Set(["x.com", "www.x.com", "mobile.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com"]);

function stop(reason: string): never {
  console.error(`boost-x-daily-20261210-2000: ${reason}`);
  process.exit(1);
}

interface CheckedPost {
  position: number;
  account: string;
  statusId: string;
  canonical: string;
  notes: string[];
}

interface CheckedList {
  posts: CheckedPost[];
  account: string;
  noteCount: number;
}

function parseAddress(raw: unknown, position: number): URL {
  const label = `posts[${position}]`;
  if (typeof raw !== "string") {
    stop(`${label} is not text; every entry must be an address string`);
  }
  if (raw !== raw.trim()) {
    stop(`${label} has surrounding whitespace; trim it before listing`);
  }
  if (raw.includes("<") || raw.includes(">")) {
    stop(`${label} still holds a placeholder; publish the post, then list its real address`);
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    stop(`${label} cannot be parsed as a web address: ${raw}`);
  }
  return parsed;
}

function checkAddress(raw: unknown, position: number): CheckedPost {
  const label = `posts[${position}]`;
  const parsed = parseAddress(raw, position);
  if (parsed.protocol !== "https:") {
    stop(`${label} must use https, not ${parsed.protocol}`);
  }
  if (parsed.username !== "" || parsed.password !== "") {
    stop(`${label} embeds credentials in the address; list the bare post address`);
  }
  if (parsed.port !== "") {
    stop(`${label} names port ${parsed.port}; a post address carries no port`);
  }
  if (parsed.search !== "" || parsed.hash !== "") {
    stop(`${label} carries a query or fragment; strip it to the bare address`);
  }
  if (!KNOWN_HOSTS.has(parsed.hostname)) {
    stop(`${label} host ${parsed.hostname} is not an X host`);
  }
  const notes: string[] = [];
  if (parsed.hostname !== "x.com") {
    notes.push(`host ${parsed.hostname} read as x.com`);
  }
  const parts = parsed.pathname.split("/").filter((part) => part.length > 0);
  const webRoute = parts[0] === "i" && parts[1] === "web";
  const expectedParts = webRoute ? 4 : 3;
  if (parts.length !== expectedParts) {
    stop(`${label} path ${parsed.pathname} has ${parts.length} segments, expected ${expectedParts}`);
  }
  const routeWord = webRoute ? parts[2] : parts[1];
  if (routeWord !== "status") {
    stop(`${label} path ${parsed.pathname} is not a status route`);
  }
  const account = webRoute ? "(web route)" : parts[0];
  const statusId = webRoute ? parts[3] : parts[2];
  if (!webRoute && !HANDLE_SHAPE.test(account)) {
    stop(`${label} account segment "${account}" is not a valid handle`);
  }
  if (!STATUS_SHAPE.test(statusId)) {
    stop(`${label} status segment "${statusId}" is not a plausible post id`);
  }
  const canonical = webRoute
    ? `https://x.com/i/web/status/${statusId}`
    : `https://x.com/${account}/status/${statusId}`;
  return { position, account, statusId, canonical, notes };
}

function checkList(candidates: unknown[]): CheckedList {
  const posts = candidates.map((candidate, index) => checkAddress(candidate, index));
  const accounts = new Set<string>();
  for (const post of posts) {
    if (post.account !== "(web route)") {
      accounts.add(post.account.toLowerCase());
    }
  }
  if (accounts.size > 1) {
    stop(`all posts must come from one X account, found: ${[...accounts].sort().join(", ")}`);
  }
  const seenCanonical = new Map<string, number>();
  const seenStatus = new Map<string, number>();
  for (const post of posts) {
    const earlierCanonical = seenCanonical.get(post.canonical);
    if (earlierCanonical !== undefined) {
      stop(`posts[${post.position}] repeats posts[${earlierCanonical}] once the host is normalised`);
    }
    seenCanonical.set(post.canonical, post.position);
    const earlierStatus = seenStatus.get(post.statusId);
    if (earlierStatus !== undefined) {
      stop(`posts[${post.position}] repeats the status id of posts[${earlierStatus}]`);
    }
    seenStatus.set(post.statusId, post.position);
  }
  let noteCount = 0;
  for (const post of posts) {
    noteCount += post.notes.length;
  }
  for (let index = 1; index < posts.length; index += 1) {
    if (BigInt(posts[index].statusId) < BigInt(posts[index - 1].statusId)) {
      noteCount += 1;
    }
  }
  const account = accounts.size === 1 ? [...accounts][0] : "(web route)";
  return { posts, account, noteCount };
}

function digestOf(list: CheckedList): string {
  let state = 2166136261;
  const material = list.posts.map((post) => post.canonical).join("\n");
  for (let index = 0; index < material.length; index += 1) {
    state ^= material.charCodeAt(index);
    state = Math.imul(state, 16777619) >>> 0;
  }
  return state.toString(16).padStart(8, "0");
}

function orderingNotes(list: CheckedList): string[] {
  const found: string[] = [];
  for (let index = 1; index < list.posts.length; index += 1) {
    const previous = BigInt(list.posts[index - 1].statusId);
    const current = BigInt(list.posts[index].statusId);
    if (current < previous) {
      found.push(
        `posts[${index}] was published before posts[${index - 1}]; ` +
          "the list is read as written, so this is a note, not an error",
      );
    }
  }
  return found;
}

function idSpan(list: CheckedList): string {
  if (list.posts.length === 0) {
    return "none";
  }
  let lowest = BigInt(list.posts[0].statusId);
  let highest = lowest;
  for (const post of list.posts) {
    const value = BigInt(post.statusId);
    if (value < lowest) {
      lowest = value;
    }
    if (value > highest) {
      highest = value;
    }
  }
  return `${lowest}..${highest}`;
}

function summaryLine(list: CheckedList, byteCount: number): string {
  const first = list.posts[0]?.statusId ?? "none";
  const last = list.posts[list.posts.length - 1]?.statusId ?? "none";
  const pieces = [
    `checked ${list.posts.length} post address(es) for @${list.account}`,
    `ids ${first}..${last} (span ${idSpan(list)})`,
    `notes ${list.noteCount}`,
    `${byteCount} source bytes copied unchanged`,
    `digest ${digestOf(list)}`,
  ];
  return pieces.join("; ");
}

const listPath = join(sourceDir, LIST_NAME);
let rawBytes: Buffer;
try {
  rawBytes = readFileSync(listPath);
} catch (error) {
  stop(`cannot read ${LIST_NAME} from ${sourceDir}: ${(error as Error).message}`);
}

if (rawBytes.length > MAX_LIST_BYTES) {
  stop(`${LIST_NAME} is ${rawBytes.length} bytes; the ceiling is ${MAX_LIST_BYTES}`);
}
if (rawBytes.length === 0) {
  stop(`${LIST_NAME} is empty; publish the posts and list their addresses first`);
}

let document: unknown;
try {
  document = JSON.parse(rawBytes.toString("utf8"));
} catch (error) {
  stop(`${LIST_NAME} is not valid JSON: ${(error as Error).message}`);
}

if (typeof document !== "object" || document === null || Array.isArray(document)) {
  stop(`${LIST_NAME} must be one JSON object holding a "posts" list`);
}

for (const key of Object.keys(document as Record<string, unknown>)) {
  if (key !== "posts") {
    stop(`${LIST_NAME} holds an unexpected key "${key}"; only "posts" belongs there`);
  }
}

const listed = (document as { posts?: unknown }).posts;
if (!Array.isArray(listed)) {
  stop(`${LIST_NAME} must hold a "posts" list of X status addresses`);
}
if (listed.length === 0) {
  stop(`${LIST_NAME} names no posts; publish the posts before submitting`);
}
if (listed.length > MAX_ENTRIES) {
  stop(`${LIST_NAME} names ${listed.length} posts; this bounty takes at most ${MAX_ENTRIES}`);
}

const checked = checkList(listed);
for (const post of checked.posts) {
  for (const note of post.notes) {
    console.error(`posts[${post.position}] note: ${note}`);
  }
}

for (const note of orderingNotes(checked)) {
  console.error(`ordering note: ${note}`);
}

mkdirSync(targetDir, { recursive: true });
writeFileSync(join(targetDir, LIST_NAME), rawBytes);
console.log(summaryLine(checked, rawBytes.length));
