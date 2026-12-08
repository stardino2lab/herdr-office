// AI Usage: 5-hour and weekly quota gauges for Claude Code, Codex, and Antigravity (agy).
// Polls only when the ai-usage panel (and its ancestors, e.g. top-strip) is visible,
// and only for providers checked by the user.

import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { exec, readTextFile, home, theme, checking, shared, setShared, layout } from "herdr";
import { parseClaude, parseCodex, parseAgy, formatReset, formatClock } from "./usage.js";
import { gripHandle, withStripDrop, isInTopStrip, isKo } from "./strip-drag.js";

const LOCAL_MS = 60_000;
const AGY_MS = 5 * 60_000;
const BAR_W = 42;
const SPIN = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const ENABLED_KEY = "ai-usage.enabled";
const DEFAULT_ENABLED = { claude: true, codex: true, agy: true };

// Fast node one-liner to grab the latest rate_limits JSON from ~/.codex/sessions (reads tail chunk only).
const CODEX_SCRIPT = [
  "const fs=require('fs'),p=require('path'),os=require('os');",
  "const root=p.join(os.homedir(),'.codex','sessions');",
  "const files=[];",
  "function walk(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){const f=p.join(d,e.name);if(e.isDirectory())walk(f);else if(e.name.endsWith('.jsonl'))files.push({f,m:fs.statSync(f).mtimeMs});}}",
  "try{walk(root);}catch{}",
  "files.sort((a,b)=>b.m-a.m);",
  "const CHUNK=65536;",
  "for(const x of files.slice(0,5)){",
  "  let fd;try{fd=fs.openSync(x.f,'r');const sz=fs.fstatSync(fd).size;const len=Math.min(sz,CHUNK);const buf=Buffer.alloc(len);fs.readSync(fd,buf,0,len,sz-len);const lines=buf.toString('utf8').split(/\\r?\\n/);",
  "  for(let i=lines.length-1;i>=0;i--){",
  "    if(!lines[i].includes('rate_limits'))continue;",
  "    try{const o=JSON.parse(lines[i]);const rl=o?.payload?.rate_limits||o?.rate_limits;if(rl&&(rl.primary||rl.secondary)){process.stdout.write(JSON.stringify(rl));process.exit(0);}}catch{}",
  "  }}catch{}finally{if(fd!==undefined)try{fs.closeSync(fd);}catch{}}",
  "}",
].join("");

// Returns true iff `ai-usage` exists in `tree` and neither it nor any ancestor has `hidden: true`.
function isNodeVisible(node, id, ancestorHidden = false) {
  if (!node) return null;
  const hidden = ancestorHidden || Boolean(node.hidden);
  if (node.id === id || node.content?.mod === id) return !hidden;
  for (const child of node.children ?? []) {
    const res = isNodeVisible(child, id, hidden);
    if (res !== null) return res;
  }
  return null;
}

function readEnabled() {
  const saved = shared(ENABLED_KEY);
  if (!saved || typeof saved !== "object") return { ...DEFAULT_ENABLED };
  return {
    claude: saved.claude !== false,
    codex: saved.codex !== false,
    agy: saved.agy !== false,
  };
}

function barColor(t, remaining) {
  if (remaining < 20) return t.blocked;
  if (remaining < 50) return t.working;
  return t.done;
}

function checkbox(t, id, on, tip, onToggle) {
  return div()
    .id(`usage-chk-${id}`)
    .size(13)
    .flex_none()
    .rounded(3)
    .border(1)
    .border_color(on ? t.accent : t.border)
    .bg(on ? t.accent : t.input)
    .flex()
    .items_center()
    .justify_center()
    .text_size(9.5)
    .font_bold()
    .text_color(t.accent_foreground)
    .cursor_pointer()
    .tooltip(tip)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => {
      cx.stop_propagation();
      onToggle(cx);
    })
    .when(on, (el) => el.child("✓"));
}

function gauge(t, label, win, showUsed, now) {
  if (!win) {
    return h_flex()
      .flex_none()
      .gap(4)
      .items_center()
      .child(div().w(16).text_size(10).text_color(t.dim).child(label))
      .child(div().w(BAR_W).h(6).rounded(3).bg(t.raised))
      .child(div().w(28).text_size(10.5).text_color(t.dim).child("—"))
      .child(div().w(40).text_size(9.5).text_color(t.dim).child(""));
  }

  const pct = showUsed ? win.used : win.remaining;
  const color = barColor(t, win.remaining);
  const fillW = Math.max(pct > 0 ? 2 : 0, Math.round((BAR_W * pct) / 100));
  const resetLeft = formatReset(win.resetsAtMs, now);
  const tipParts = [
    `${label === "5h" ? "5시간" : "주간"}: ${win.remaining}% 남음 (${win.used}% 사용)`,
  ];
  if (resetLeft) tipParts.push(`리셋 ${resetLeft} 후 (${formatClock(win.resetsAtMs)})`);
  else if (win.expired) tipParts.push("리셋 완료");

  return h_flex()
    .flex_none()
    .gap(4)
    .items_center()
    .tooltip(tipParts.join(" · "))
    .child(div().w(16).text_size(10).text_color(t.dim).child(label))
    .child(
      div()
        .w(BAR_W)
        .h(6)
        .rounded(3)
        .bg(t.raised)
        .overflow_hidden()
        .child(div().h(6).w(fillW).rounded(3).bg(color)),
    )
    .child(div().w(28).text_size(10.5).text_color(t.foreground).child(`${pct}%`))
    .child(div().w(40).truncate().text_size(9.5).text_color(t.dim).child(resetLeft ?? ""));
}

function row(t, id, name, data, opts) {
  const { showUsed, now, loading, lite, enabled, ko, onToggle, chkTip } = opts;
  return h_flex()
    .id(`usage-${id}`)
    .h(25)
    .px(8)
    .gap(6)
    .items_center()
    .child(checkbox(t, id, enabled, chkTip, onToggle))
    .child(
      div()
        .w(74)
        .flex_none()
        .truncate()
        .text_size(11.5)
        .font_medium()
        .text_color(enabled ? t.foreground : t.dim)
        .cursor_pointer()
        .tooltip(chkTip)
        .on_click((_e, cx) => onToggle(cx))
        .child(name),
    )
    .when(!enabled, (el) =>
      el.child(div().text_size(10.5).text_color(t.dim).child(ko ? "조회 꺼짐" : "Off")),
    )
    .when(enabled && loading && !data, (el) =>
      el.child(h_flex().gap(5).items_center().text_size(10.5).text_color(t.dim)
        .child(lite ? div().w(10).child("…") : div().w(10).frames(SPIN, 100))
        .child(ko ? "조회 중…" : "Loading…")),
    )
    .when(enabled && (!loading || Boolean(data)), (el) =>
      el
        .child(gauge(t, "5h", data?.h5 ?? null, showUsed, now))
        .child(div().flex_1().min_w(4))
        .child(gauge(t, "7d", data?.d7 ?? null, showUsed, now)),
    );
}

export default class AiUsage extends View {
  init(_props, cx) {
    this.claude = null;
    this.codex = null;
    this.agyGemini = null;
    this.agyClaudeGpt = null;
    this.showUsed = false; // false = 남은 양(%), true = 사용량(%)
    this.busyClaude = false;
    this.busyCodex = false;
    this.busyAgy = false;
    this.lastAgyError = null;
    this.lastLocalAt = 0;
    this.lastAgyAt = 0;
    this.wasVisible = false;

    if (checking()) return;

    if (this.isVisible()) {
      this.wasVisible = true;
      this.refreshAll(cx);
    }
    cx.timer.every(LOCAL_MS, (cx) => this.refreshLocal(cx));
    cx.timer.every(AGY_MS, (cx) => this.refreshAgy(cx));
  }

  isVisible() {
    const tree = layout();
    if (!tree) return true;
    const vis = isNodeVisible(tree, "ai-usage");
    return vis !== false;
  }

  toggleProvider(key, cx) {
    const cur = readEnabled();
    const next = { ...cur, [key]: !cur[key] };
    setShared(ENABLED_KEY, next);
    if (key === "agy" && !next.agy) this.lastAgyError = null;
    if (next[key] && this.isVisible()) {
      if (key === "claude") this.refreshClaude(cx);
      else if (key === "codex") this.refreshCodex(cx);
      else if (key === "agy") this.refreshAgy(cx);
    }
    cx.notify();
  }

  refreshClaude(cx) {
    if (this.busyClaude || !this.isVisible() || !readEnabled().claude) return;
    this.busyClaude = true;
    this.lastLocalAt = Date.now();
    cx.spawn(async (cx) => {
      try {
        const claudePath = `${home()}/.claude/usage-monitor/rate_limits.json`;
        const claudeText = await readTextFile(claudePath).catch(() => null);
        if (claudeText) this.claude = parseClaude(claudeText, Date.now());
      } finally {
        this.busyClaude = false;
        cx.notify();
      }
    });
  }

  refreshCodex(cx) {
    if (this.busyCodex || !this.isVisible() || !readEnabled().codex) return;
    this.busyCodex = true;
    this.lastLocalAt = Date.now();
    cx.spawn(async (cx) => {
      try {
        const codexRes = await exec("node", ["-e", CODEX_SCRIPT], { timeout: 8000 }).catch(() => null);
        if (codexRes?.code === 0 && codexRes.stdout) {
          const parsed = parseCodex(codexRes.stdout, Date.now());
          if (parsed) this.codex = parsed;
        }
      } finally {
        this.busyCodex = false;
        cx.notify();
      }
    });
  }

  refreshLocal(cx) {
    if (!this.isVisible()) return;
    const enabled = readEnabled();
    if (enabled.claude) this.refreshClaude(cx);
    if (enabled.codex) this.refreshCodex(cx);
  }

  refreshAgy(cx) {
    if (this.busyAgy || !this.isVisible() || !readEnabled().agy) return;
    this.busyAgy = true;
    this.lastAgyAt = Date.now();
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const res = await exec("agy", ["-p", "/usage", "--print-timeout", "20s"], { timeout: 25_000 });
        if (res.code === 0 && res.stdout) {
          const parsed = parseAgy(res.stdout, Date.now());
          if (parsed.gemini) this.agyGemini = parsed.gemini;
          if (parsed.claudeGpt) this.agyClaudeGpt = parsed.claudeGpt;
          this.lastAgyError = null;
        } else {
          this.lastAgyError = res.stderr?.trim() || `exit ${res.code}`;
        }
      } catch (e) {
        this.lastAgyError = String(e?.message ?? e);
      } finally {
        this.busyAgy = false;
        cx.notify();
      }
    });
  }

  refreshAll(cx) {
    if (!this.isVisible()) return;
    this.refreshLocal(cx);
    this.refreshAgy(cx);
  }

  render(cx) {
    const t = theme();
    const now = Date.now();
    const visible = this.isVisible();
    const enabled = readEnabled();

    // When the panel transitions from hidden to visible, trigger stale refreshes once (via timer to avoid notifying inside render).
    if (visible && !this.wasVisible && !checking()) {
      this.wasVisible = true;
      const needLocal = (enabled.claude || enabled.codex) && now - this.lastLocalAt >= LOCAL_MS;
      const needAgy = enabled.agy && now - this.lastAgyAt >= AGY_MS;
      if (needLocal || needAgy) {
        cx.timer.after(0, (cx) => {
          if (needLocal) this.refreshLocal(cx);
          if (needAgy) this.refreshAgy(cx);
        });
      }
    } else if (!visible) {
      this.wasVisible = false;
    }

    const busy = this.busyClaude || this.busyCodex || this.busyAgy;
    const lite = Boolean(shared("herdr-office.lite"));

    const ko = isKo();
    const inStrip = isInTopStrip("ai-usage");
    const root = v_flex()
      .id("ai-usage")
      .size_full()
      .min_h(0)
      .bg(t.chrome)
      .border_l(1)
      .border_color(t.border)
      .child(
        h_flex()
          .h(28)
          .px(8)
          .gap(6)
          .items_center()
          .border_b(1)
          .border_color(t.border)
          .when(inStrip, (el) => el.child(gripHandle(t, "ai-usage")))
          .child(div().text_size(11.5).font_semibold().text_color(t.foreground).child(ko ? "사용량" : "Usage"))
          .when(enabled.agy && Boolean(this.lastAgyError), (el) =>
            el.child(div().text_size(10).text_color(t.blocked).tooltip(this.lastAgyError).child(ko ? "AGY 오류" : "AGY err")),
          )
          .child(div().flex_1())
          .child(
            div()
              .id("usage-mode")
              .px(6)
              .h(18)
              .flex()
              .items_center()
              .rounded(4)
              .border(1)
              .border_color(t.border)
              .text_size(10)
              .text_color(t.muted)
              .cursor_pointer()
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .tooltip(ko ? "남은 양 / 사용량 표기 전환" : "Toggle remaining / used %")
              .on_click((_e, cx) => {
                this.showUsed = !this.showUsed;
                cx.notify();
              })
              .child(this.showUsed ? (ko ? "사용 %" : "Used %") : (ko ? "남음 %" : "Left %")),
          )
          .child(
            div()
              .id("usage-refresh")
              .w(20)
              .h(18)
              .flex()
              .items_center()
              .justify_center()
              .rounded(4)
              .text_size(11.5)
              .text_color(busy ? t.accent : t.muted)
              .cursor_pointer()
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .tooltip(ko ? "선택된 항목 새로고침" : "Refresh enabled")
              .on_click((_e, cx) => this.refreshAll(cx))
              .when(busy && !lite, (el) => el.frames(SPIN, 100))
              .when(busy && lite, (el) => el.child("…"))
              .when(!busy, (el) => el.child("↻")),
          ),
      )
      .child(
        v_flex()
          .flex_1()
          .min_h(0)
          .py(4)
          .justify_center()
          .child(row(t, "claude", "Claude", this.claude, {
            showUsed: this.showUsed,
            now,
            loading: this.busyClaude,
            lite,
            enabled: enabled.claude,
            ko,
            chkTip: ko ? "Claude 조회 켜기/끄기" : "Toggle Claude polling",
            onToggle: (cx) => this.toggleProvider("claude", cx),
          }))
          .child(row(t, "codex", "Codex", this.codex, {
            showUsed: this.showUsed,
            now,
            loading: this.busyCodex,
            lite,
            enabled: enabled.codex,
            ko,
            chkTip: ko ? "Codex 조회 켜기/끄기" : "Toggle Codex polling",
            onToggle: (cx) => this.toggleProvider("codex", cx),
          }))
          .child(row(t, "agy-gem", "AGY · Gemini", this.agyGemini, {
            showUsed: this.showUsed,
            now,
            loading: this.busyAgy,
            lite,
            enabled: enabled.agy,
            ko,
            chkTip: ko ? "AGY 조회 켜기/끄기" : "Toggle AGY polling",
            onToggle: (cx) => this.toggleProvider("agy", cx),
          }))
          .child(row(t, "agy-cg", "AGY · Cl/GPT", this.agyClaudeGpt, {
            showUsed: this.showUsed,
            now,
            loading: this.busyAgy,
            lite,
            enabled: enabled.agy,
            ko,
            chkTip: ko ? "AGY 조회 켜기/끄기" : "Toggle AGY polling",
            onToggle: (cx) => this.toggleProvider("agy", cx),
          })),
      );
    return inStrip ? withStripDrop(root, t, "ai-usage", this) : root;
  }
}
