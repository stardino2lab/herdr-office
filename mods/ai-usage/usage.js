// Pure parsers and formatters for Claude Code, Codex, and Antigravity (agy) usage limits.

const clampPct = (v) => Math.max(0, Math.min(100, Math.round(v)));

/** Normalizes a rate-limit window into { remaining, used, resetsAtMs, expired }. */
function makeWindow(remainingPct, resetsAtMs, now) {
  if (remainingPct == null || Number.isNaN(remainingPct)) return null;
  const validReset = Number.isFinite(resetsAtMs) && resetsAtMs > 86_400_000; // ignore 1970-01-01
  const expired = validReset && resetsAtMs <= now;
  const remaining = expired ? 100 : clampPct(remainingPct);
  return {
    remaining,
    used: 100 - remaining,
    resetsAtMs: validReset && !expired ? resetsAtMs : null,
    expired,
  };
}

/** Parses ~/.claude/usage-monitor/rate_limits.json */
export function parseClaude(text, now = Date.now()) {
  if (!text) return null;
  try {
    const obj = JSON.parse(text);
    const rl = obj?.rate_limits;
    if (!rl) return null;
    const h5 = rl.five_hour;
    const d7 = rl.seven_day;
    const h5Used = h5?.used_percentage ?? h5?.used_percent;
    const d7Used = d7?.used_percentage ?? d7?.used_percent;
    return {
      h5: h5Used != null ? makeWindow(100 - h5Used, (h5.resets_at ?? 0) * 1000, now) : null,
      d7: d7Used != null ? makeWindow(100 - d7Used, (d7.resets_at ?? 0) * 1000, now) : null,
      updatedAt: obj.captured_at ? Date.parse(obj.captured_at) : now,
    };
  } catch {
    return null;
  }
}

/** Parses Codex rate_limits JSON extracted from ~/.codex/sessions/*.jsonl */
export function parseCodex(text, now = Date.now()) {
  if (!text) return null;
  try {
    const rl = JSON.parse(text);
    if (!rl) return null;
    const p = rl.primary;
    const s = rl.secondary;
    return {
      h5: p?.used_percent != null ? makeWindow(100 - p.used_percent, (p.resets_at ?? 0) * 1000, now) : null,
      d7: s?.used_percent != null ? makeWindow(100 - s.used_percent, (s.resets_at ?? 0) * 1000, now) : null,
      updatedAt: now,
    };
  } catch {
    return null;
  }
}

/**
 * Parses `agy -p "/usage"` TSV output:
 *   Gemini Models\tWeekly Limit Remaining\t98%\t2026-12-04T12:28:47Z
 *   Gemini Models\tFive Hour Limit Remaining\t95%\t2026-11-27T17:28:47Z
 *   Claude and GPT models\tWeekly Limit Remaining\t100%\t1970-01-01T00:00:00Z
 *   Claude and GPT models\tFive Hour Limit Remaining\t100%\t1970-01-01T00:00:00Z
 */
export function parseAgy(stdout, now = Date.now()) {
  if (!stdout) return { gemini: null, claudeGpt: null };
  const gemini = { h5: null, d7: null, updatedAt: now };
  const claudeGpt = { h5: null, d7: null, updatedAt: now };

  for (const raw of stdout.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const cols = line.split("\t").map((s) => s.trim());
    if (cols.length < 3) continue;
    const [group, kind, pctStr, resetStr] = cols;
    const m = pctStr.match(/(\d+(?:\.\d+)?)\s*%/);
    if (!m) continue;
    const pct = Number(m[1]);
    const resetMs = resetStr ? Date.parse(resetStr) : NaN;
    const win = makeWindow(pct, resetMs, now);

    const target = /gemini/i.test(group)
      ? gemini
      : /claude|gpt/i.test(group)
        ? claudeGpt
        : null;
    if (!target) continue;

    if (/five\s*hour|5\s*h/i.test(kind)) target.h5 = win;
    else if (/week|7\s*d/i.test(kind)) target.d7 = win;
  }

  return {
    gemini: gemini.h5 || gemini.d7 ? gemini : null,
    claudeGpt: claudeGpt.h5 || claudeGpt.d7 ? claudeGpt : null,
  };
}

/** Formats remaining time until reset compactly (e.g. "3h12m", "5d2h"). */
export function formatReset(resetsAtMs, now = Date.now()) {
  if (!resetsAtMs || resetsAtMs <= now) return null;
  const mins = Math.max(1, Math.round((resetsAtMs - now) / 60_000));
  const days = Math.floor(mins / 1440);
  const hours = Math.floor((mins % 1440) / 60);
  const remMins = mins % 60;
  if (days > 0) return hours > 0 ? `${days}d${hours}h` : `${days}d`;
  if (hours > 0) return remMins > 0 ? `${hours}h${remMins}m` : `${hours}h`;
  return `${remMins}m`;
}

/** Formats local wall-clock reset time for tooltips. */
export function formatClock(resetsAtMs) {
  if (!resetsAtMs) return "";
  const d = new Date(resetsAtMs);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${mm}/${dd} ${hh}:${mi}`;
}
