// Git Board: live git branch, dirty counts, and ahead/behind for every open Herdr space.
// Always single-column with scroll, dirty/unpushed repos sorted first, plus a dirty-only filter toggle.

import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { spaces, panes, exec, run, theme, checking } from "herdr";
import { parseStatusV2 } from "./git.js";
import { gripHandle, withStripDrop, isInTopStrip, isKo } from "./strip-drag.js";

const POLL_MS = 45_000;
const SPIN = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

// Where a space actually is right now: its first terminal's live cwd, else its initial folder.
function place(s, ps) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder || "";
}

function summaryBadges(t, st) {
  if (!st) return [div().text_size(10).text_color(t.dim).child("…")];
  if (st.notGit) return [div().text_size(10).text_color(t.dim).child("no git")];
  if (st.error) return [div().text_size(10).text_color(t.dim).child("—")];

  const out = [];
  if (st.modified > 0) out.push(div().flex_none().text_size(10.5).text_color(t.working).child(`~${st.modified}`));
  if (st.untracked > 0) out.push(div().flex_none().text_size(10.5).text_color(t.done).child(`+${st.untracked}`));
  if (!st.dirty) out.push(div().flex_none().text_size(10).text_color(t.dim).child("clean"));
  if (st.ahead > 0) out.push(div().flex_none().text_size(10.5).text_color(t.accent).child(`↑${st.ahead}`));
  if (st.behind > 0) out.push(div().flex_none().text_size(10.5).text_color(t.blocked).child(`↓${st.behind}`));
  return out;
}

function repoRow(t, s, folder, st) {
  const dotColor = !st || st.notGit || st.error
    ? t.dim
    : st.dirty
      ? t.working
      : st.ahead > 0 || st.behind > 0
        ? t.accent
        : t.done;

  const tipLines = [
    `${s.name}${s.machine ? ` [${s.machine}]` : ""}${st?.branch ? ` · ${st.branch}` : ""}`,
  ];
  if (st?.files?.length) tipLines.push(...st.files);
  else if (st && !st.notGit && !st.error && !st.dirty) tipLines.push("변경 사항 없음");
  if (folder) tipLines.push(folder);

  return h_flex()
    .id(`gb-${s.id}`)
    .h(25)
    .px(8)
    .gap(6)
    .items_center()
    .rounded(5)
    .when(s.active, (el) => el.bg(t.selected))
    .cursor_pointer()
    .hover((st) => st.bg(t.hover))
    .tooltip(tipLines.join("\n"))
    .on_click(() => run("space.select", { id: s.id }))
    .child(div().size(6).flex_none().rounded(3).bg(dotColor))
    .child(
      div()
        .w(96)
        .flex_none()
        .truncate()
        .text_size(11.5)
        .font_medium()
        .text_color(t.foreground)
        .child(s.name),
    )
    .when(Boolean(s.machine), (el) =>
      el.child(
        div()
          .flex_none()
          .px(4)
          .h(15)
          .flex()
          .items_center()
          .rounded(3)
          .bg(t.raised)
          .text_size(9)
          .text_color(t.muted)
          .child(s.machine),
      ),
    )
    .when(Boolean(st?.branch), (el) =>
      el.child(div().flex_1().min_w(0).truncate().text_size(10.5).text_color(t.dim).child(st.branch)),
    )
    .when(!st?.branch, (el) => el.child(div().flex_1().min_w(0)))
    .children(summaryBadges(t, st));
}

export default class GitBoard extends View {
  init(_props, cx) {
    this.statusByKey = {}; // `${machine ?? ""}:${folder}` -> parsed status
    this.busy = false;
    this.manualBusy = false;
    this.onlyDirty = false;
    this.lastKey = "";

    if (checking()) return;

    this.refresh(cx);
    cx.timer.every(POLL_MS, (cx) => this.refresh(cx));
  }

  refresh(cx, { manual = false } = {}) {
    if (this.busy) return;
    const list = spaces();
    const ps = panes();
    const targets = [];
    const seen = new Set();
    for (const s of list) {
      const folder = place(s, ps);
      if (!folder) continue;
      const key = `${s.machine ?? ""}:${folder}`;
      if (seen.has(key)) continue;
      seen.add(key);
      targets.push({ key, folder, machine: s.machine ?? null });
    }
    if (targets.length === 0) return;

    this.busy = true;
    this.manualBusy = manual;
    if (manual) cx.notify();
    cx.spawn(async (cx) => {
      try {
        // Run sequentially to avoid spawning many git.exe processes at once on low-end PCs.
        for (const tgt of targets) {
          try {
            const res = await exec(
              "git",
              ["-C", tgt.folder, "status", "--porcelain=v2", "--branch"],
              { on: tgt.machine, timeout: 6000 },
            );
            if (res.code === 0) {
              this.statusByKey[tgt.key] = parseStatusV2(res.stdout);
            } else if (/not a git repository/i.test(res.stderr ?? "")) {
              this.statusByKey[tgt.key] = { notGit: true, urgent: false };
            } else {
              this.statusByKey[tgt.key] = { error: true, urgent: false };
            }
          } catch {
            this.statusByKey[tgt.key] = { error: true, urgent: false };
          }
        }
      } finally {
        this.busy = false;
        this.manualBusy = false;
        cx.notify();
      }
    });
  }

  render(cx) {
    const t = theme();
    const list = spaces();
    const ps = panes();
    const resolved = list.map((s) => ({ s, folder: place(s, ps) }));
    const sig = resolved.map((x) => `${x.s.id}:${x.folder}`).join("|");
    if (!checking() && sig !== this.lastKey) {
      this.lastKey = sig;
      this.refresh(cx);
    }

    const items = resolved.map(({ s, folder }, idx) => {
      const key = `${s.machine ?? ""}:${folder}`;
      return { s, folder, st: this.statusByKey[key] ?? null, idx };
    });

    // Put dirty / unpushed repos first, keep original space order otherwise.
    items.sort((a, b) => {
      const au = a.st?.urgent ? 1 : 0;
      const bu = b.st?.urgent ? 1 : 0;
      if (au !== bu) return bu - au;
      return a.idx - b.idx;
    });

    const urgentCount = items.filter((x) => x.st?.urgent).length;
    const shown = this.onlyDirty ? items.filter((x) => x.st?.urgent) : items;

    let body;
    if (items.length === 0) {
      body = div().flex_1().flex().items_center().justify_center().text_size(11).text_color(t.dim).child("열린 스페이스가 없습니다.");
    } else if (shown.length === 0) {
      body = div().flex_1().flex().items_center().justify_center().text_size(11).text_color(t.dim).child(`변경된 레포 없음 (전체 ${items.length}개)`);
    } else {
      body = v_flex()
        .id("gb-list")
        .flex_1()
        .min_h(0)
        .px(4)
        .py(4)
        .overflow_y_scrollbar()
        .children(shown.map(({ s, folder, st }) => repoRow(t, s, folder, st)));
    }

    const ko = isKo();
    const inStrip = isInTopStrip("git-board");
    const root = v_flex()
      .id("git-board")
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
          .when(inStrip, (el) => el.child(gripHandle(t, "git-board")))
          .child(div().text_size(11.5).font_semibold().text_color(t.foreground).child(ko ? "Git 현황" : "Git"))
          .when(urgentCount > 0, (el) =>
            el.child(div().text_size(10.5).text_color(t.working).child(ko ? `${urgentCount} 변경` : `${urgentCount} dirty`)),
          )
          .child(div().flex_1())
          .child(
            div()
              .id("gb-filter")
              .px(6)
              .h(18)
              .flex()
              .items_center()
              .rounded(4)
              .border(1)
              .border_color(this.onlyDirty ? t.accent : t.border)
              .text_size(10)
              .text_color(this.onlyDirty ? t.accent : t.muted)
              .cursor_pointer()
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .tooltip(ko ? "전체 / 변경된 레포만 보기 전환" : "Toggle all / dirty repos")
              .on_click((_e, cx) => {
                this.onlyDirty = !this.onlyDirty;
                cx.notify();
              })
              .child(this.onlyDirty ? (ko ? "변경만" : "Dirty") : (ko ? `전체 ${items.length}` : `All ${items.length}`)),
          )
          .child(
            div()
              .id("gb-refresh")
              .w(20)
              .h(18)
              .flex()
              .items_center()
              .justify_center()
              .rounded(4)
              .text_size(11.5)
              .text_color(this.manualBusy ? t.accent : t.muted)
              .cursor_pointer()
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .tooltip(ko ? "Git 상태 새로고침" : "Refresh Git status")
              .on_click((_e, cx) => this.refresh(cx, { manual: true }))
              .when(this.manualBusy, (el) => el.frames(SPIN, 100))
              .when(!this.manualBusy, (el) => el.child("↻")),
          ),
      )
      .child(body);
    return inStrip ? withStripDrop(root, t, "git-board", this) : root;
  }
}
