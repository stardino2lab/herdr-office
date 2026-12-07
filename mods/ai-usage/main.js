// AI Usage: 5-hour and weekly quota gauges for Claude Code, Codex, and Antigravity (agy).
// Local files (Claude statusLine capture & Codex session JSONL) refresh every 30s;
// `agy -p "/usage"` refreshes every 5 minutes in the background.

import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { exec, readTextFile, home, theme, checking, shared } from "herdr";
import { parseClaude, parseCodex, parseAgy, formatReset, formatClock } from "./usage.js";
import { gripHandle, withStripDrop, isInTopStrip, isKo } from "./strip-drag.js";

const LOCAL_MS = 60_000;
const AGY_MS = 5 * 60_000;
const BAR_W = 42;
const SPIN = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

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

function barColor(t, remaining) {
  if (remaining < 20) return t.blocked;
  if (remaining < 50) return t.working;
  return t.done;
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

function row(t, id, name, data, showUsed, now, loading = false, lite = false) {
  return h_flex()
    .id(`usage-${id}`)
    .h(25)
    .px(10)
    .gap(8)
    .items_center()
    .child(div().w(78).flex_none().truncate().text_size(11.5).font_medium().text_color(t.foreground).child(name))
    .when(loading && !data, (el) =>
      el.child(h_flex().gap(5).items_center().text_size(10.5).text_color(t.dim)
        .child(lite ? div().w(10).child("…") : div().w(10).frames(SPIN, 100))
        .child("조회 중…")),
    )
    .when(!loading || Boolean(data), (el) =>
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
    this.busyLocal = false;
    this.busyAgy = false;
    this.lastAgyError = null;

    if (checking()) return;

    this.refreshLocal(cx);
    this.refreshAgy(cx);
    cx.timer.every(LOCAL_MS, (cx) => this.refreshLocal(cx));
    cx.timer.every(AGY_MS, (cx) => this.refreshAgy(cx));
  }

  refreshLocal(cx) {
    if (this.busyLocal) return;
    this.busyLocal = true;
    cx.spawn(async (cx) => {
      try {
        const claudePath = `${home()}/.claude/usage-monitor/rate_limits.json`;
        const [claudeText, codexRes] = await Promise.all([
          readTextFile(claudePath).catch(() => null),
          exec("node", ["-e", CODEX_SCRIPT], { timeout: 8000 }).catch(() => null),
        ]);
        const now = Date.now();
        if (claudeText) this.claude = parseClaude(claudeText, now);
        if (codexRes?.code === 0 && codexRes.stdout) {
          const parsed = parseCodex(codexRes.stdout, now);
          if (parsed) this.codex = parsed;
        }
      } finally {
        this.busyLocal = false;
        cx.notify();
      }
    });
  }

  refreshAgy(cx) {
    if (this.busyAgy) return;
    this.busyAgy = true;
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
    this.refreshLocal(cx);
    this.refreshAgy(cx);
  }

  render(cx) {
    const t = theme();
    const now = Date.now();
    const busy = this.busyLocal || this.busyAgy;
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
          .when(Boolean(this.lastAgyError), (el) =>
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
              .tooltip(ko ? "지금 새로고침" : "Refresh now")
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
          .child(row(t, "claude", "Claude", this.claude, this.showUsed, now))
          .child(row(t, "codex", "Codex", this.codex, this.showUsed, now))
          .child(row(t, "agy-gem", "AGY · Gemini", this.agyGemini, this.showUsed, now, this.busyAgy, lite))
          .child(row(t, "agy-cg", "AGY · Cl/GPT", this.agyClaudeGpt, this.showUsed, now, this.busyAgy, lite)),
      );
    return inStrip ? withStripDrop(root, t, "ai-usage", this) : root;
  }
}
