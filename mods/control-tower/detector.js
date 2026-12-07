// Reads an agent's approval dialog off its terminal screen. Pure: text in, facts out.
//
// Checks that an approval choice list ends the screen with the default "Yes"
// option selected (so Enter approves), then extracts the dialog body for
// safety.js to run blacklist rules against.

const COMMON_HEADERS = [
  [/^Bash command\b/i, "bash"],
  [/^Edit file\b/i, "edit"],
  [/^(?:Create|Write|Overwrite|Update) file\b/i, "write"],
  [/^Read file\b/i, "read"],
  [/^(?:Fetch|WebFetch|WebSearch)\b/i, "fetch"],
  [/^(?:Tool use|MCP|Skill|Notebook)/i, "tool"],
  [/^Would you like to run the following command\?/i, "bash"],
  [/^Would you like to (?:make|apply) the following (?:edits|changes)\?/i, "edit"],
];

const FIRST_RE = /^(?:[❯›>]\s*)?1\.\s+\S/;
const SELECTED_RE = /^[❯›>]\s*1\.\s+(?:Yes|Allow|Approve|Proceed|Run|Continue|OK)\b/i;

export const SPECS = {
  "claude-code": { headers: COMMON_HEADERS, first: FIRST_RE, selected: SELECTED_RE },
  codex: { headers: COMMON_HEADERS, first: FIRST_RE, selected: SELECTED_RE },
};

const GENERIC_SPEC = { headers: COMMON_HEADERS, first: FIRST_RE, selected: SELECTED_RE };

// Terminal escape sequences: CSI, OSC, and two-character escapes.
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[@-Z\\-_]/g;
// A dialog's frame. Only box-drawing characters: an ASCII "|" or "-" may be
// part of the command, so they stay.
const EDGE = /^[\s│┃║]+|[\s│┃║]+$/g;
const RULE = /^[\s─━═╭╮╰╯┌┐└┘┄┈╌]+$/;

// How far below the first answer the screen may go on: other answers and hints.
const TAIL = 10;
// Fallback lookback above "1. Yes" when no known header line is present.
const LOOKBACK = 25;

/** The screen as trimmed lines without colors or frames; frame-only lines become "". */
export function cleanLines(screen) {
  return (screen ?? "")
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => {
      const bare = line.replace(ANSI, "");
      return RULE.test(bare) ? "" : bare.replace(EDGE, "");
    });
}

// A short fingerprint of what was read, to tell whether the same dialog is
// still on screen a moment later.
function fingerprint(text) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return `${text.length}:${h.toString(16)}`;
}

const NOT_FOUND = { found: false, complete: false, why: "no-dialog", kind: null, command: null, signature: null };

/**
 * Reads the approval dialog at the end of a terminal's screen.
 *
 * @param app    the agent's app name (AgentInfo.app), e.g. "claude-code"
 * @param screen the terminal's recent text (`hc read <t>`)
 * @returns {{ found: boolean, complete: boolean, why: string | null,
 *            kind: string | null, command: string | null, signature: string | null }}
 */
export function parseDialog(app, screen) {
  const spec = SPECS[app] ?? GENERIC_SPEC;

  const lines = cleanLines(screen);
  while (lines.length && lines.at(-1) === "") lines.pop();

  // The answer list: its last "1. …" line, with little but answers/hints after it.
  let first = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (spec.first.test(lines[i])) { first = i; break; }
  }
  if (first < 0) return NOT_FOUND;
  if (lines.slice(first + 1).filter(Boolean).length > TAIL) return NOT_FOUND;

  // Use the nearest known header above the answer list; fall back to recent lines
  // if the agent uses an unrecognised header format.
  let top = Math.max(0, first - LOOKBACK);
  let kind = "unknown";
  for (let i = first - 1; i >= 0; i--) {
    const hit = spec.headers.find(([re]) => re.test(lines[i]));
    if (hit) {
      top = i + 1;
      kind = hit[1];
      break;
    }
  }

  const body = lines.slice(top, first).filter(Boolean);
  const command = body.join("\n");
  const read = { kind, command, signature: fingerprint(`${kind}\n${command}\n${lines[first]}`) };

  if (!spec.selected.test(lines[first])) {
    return { found: true, complete: false, why: "not-default", ...read };
  }

  return { found: true, complete: true, why: null, ...read };
}
