// Left-most vertical control rail inside top-strip:
// - Toggle top-strip mods (and control-tower wherever it is docked) on/off
// - Reorder top-strip mods via drag grip (⋮⋮) or up/down arrows (▲/▼)
// - Switch control-tower between right sidebar (full height) and top-strip
import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { layout, run, theme, shared, setShared, nextCommand, props } from "herdr";

const RAIL_ID = "strip-rail";
const STRIP_ID = "top-strip";
const WORK_BODY_ID = "work-body";
const TOWER_ID = "control-tower";
const WIDE = 118;
const NARROW = 34;

const META = {
  "b054146ccf44350a67983e22006547abf": { ko: "오피스", en: "Office", shortKo: "오", shortEn: "Of" },
  "git-board": { ko: "Git", en: "Git", shortKo: "G", shortEn: "G" },
  "sys-ports": { ko: "포트", en: "Ports", shortKo: "포", shortEn: "Pt" },
  "ai-usage": { ko: "AI 사용량", en: "AI Usage", shortKo: "AI", shortEn: "AI" },
  "control-tower": { ko: "관제탑", en: "Tower", shortKo: "관", shortEn: "CT" },
};

function isKo() {
  const l = shared("control-tower.lang");
  if (l) return l === "ko";
  try {
    return new Intl.DateTimeFormat().resolvedOptions().locale.startsWith("ko");
  } catch {
    return false;
  }
}

function findNode(node, id) {
  if (!node) return null;
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

function cloneTree(tree) {
  return JSON.parse(JSON.stringify(tree));
}

export default class StripRail extends View {
  init(_props, cx) {
    this.width = WIDE;
    this.dragging = null; // panel id being dragged
    this.over = null; // panel id currently hovered while dragging
    cx.spawn(async () => {
      for (;;) {
        const cmd = await nextCommand();
        if (cmd === "en" || cmd === "ko") setShared("control-tower.lang", cmd);
        else if (cmd === "toggle-lang") this.toggleLang();
        else if (cmd === "toggle-strip") this.toggleTopStrip();
      }
    });
  }

  toggleTopStrip() {
    const tree = layout();
    if (!tree) return;
    const next = cloneTree(tree);
    const strip = findNode(next, STRIP_ID);
    const body = findNode(next, WORK_BODY_ID);
    if (!strip) return;

    const collapsing = !strip.hidden;
    if (collapsing) {
      // If control-tower is currently visible inside top-strip, dock it to the right before collapsing.
      const inStripIdx = (strip.children ?? []).findIndex((c) => c.id === TOWER_ID);
      if (inStripIdx >= 0 && body?.children && !strip.children[inStripIdx].hidden) {
        const [tower] = strip.children.splice(inStripIdx, 1);
        tower.hidden = false;
        tower.size = { px: 320 };
        tower.min = 240;
        tower.max = 560;
        body.children.push(tower);
      }
      strip.hidden = true;
    } else {
      strip.hidden = false;
    }

    run("layout.set", { layout: next });
  }

  toggleTowerFromBar() {
    const tree = layout();
    if (!tree) return;
    const next = cloneTree(tree);
    const strip = findNode(next, STRIP_ID);
    const body = findNode(next, WORK_BODY_ID);
    const tower = findNode(next, TOWER_ID);
    if (!tower) return;

    const inStripIdx = (strip?.children ?? []).findIndex((c) => c.id === TOWER_ID);
    const visible = !tower.hidden && !(inStripIdx >= 0 && strip?.hidden);

    if (visible) {
      tower.hidden = true;
    } else {
      // If top-strip is collapsed and tower is still inside it, move tower to right sidebar so it appears.
      if (inStripIdx >= 0 && strip?.hidden && body?.children) {
        const [moved] = strip.children.splice(inStripIdx, 1);
        moved.hidden = false;
        moved.size = { px: 320 };
        moved.min = 240;
        moved.max = 560;
        body.children.push(moved);
      } else {
        tower.hidden = false;
      }
    }

    run("layout.set", { layout: next });
  }

  // Returns ordered list of top-strip panel nodes (excluding strip-rail itself).
  stripPanels(tree) {
    const strip = findNode(tree, STRIP_ID);
    return (strip?.children ?? []).filter((c) => c.id !== RAIL_ID && c.type === "block");
  }

  movePanel(fromId, toIndex) {
    const tree = layout();
    if (!tree) return;
    const next = cloneTree(tree);
    const strip = findNode(next, STRIP_ID);
    if (!strip?.children) return;

    const railIdx = strip.children.findIndex((c) => c.id === RAIL_ID);
    const panels = strip.children.filter((c) => c.id !== RAIL_ID);
    const fromIdx = panels.findIndex((c) => c.id === fromId);
    if (fromIdx < 0) return;

    const clamped = Math.max(0, Math.min(panels.length - 1, toIndex));
    if (fromIdx === clamped) return;

    const [moved] = panels.splice(fromIdx, 1);
    panels.splice(clamped, 0, moved);

    const rail = railIdx >= 0 ? [strip.children[railIdx]] : [];
    strip.children = [...rail, ...panels];
    run("layout.set", { layout: next });
  }

  toggleTowerDock() {
    const tree = layout();
    if (!tree) return;
    const next = cloneTree(tree);
    const strip = findNode(next, STRIP_ID);
    const body = findNode(next, WORK_BODY_ID);
    if (!strip?.children || !body?.children) return;

    const inStripIdx = strip.children.findIndex((c) => c.id === TOWER_ID);
    const inBodyIdx = body.children.findIndex((c) => c.id === TOWER_ID);

    if (inStripIdx >= 0) {
      const [tower] = strip.children.splice(inStripIdx, 1);
      tower.hidden = false;
      tower.size = { px: 320 };
      tower.min = 240;
      tower.max = 560;
      body.children.push(tower);
    } else if (inBodyIdx >= 0) {
      const [tower] = body.children.splice(inBodyIdx, 1);
      tower.hidden = false;
      tower.size = { weight: 1.2 };
      tower.min = 220;
      delete tower.max;
      strip.children.push(tower);
    } else {
      return;
    }

    run("layout.set", { layout: next });
  }

  togglePanel(id, isOn) {
    run(isOn ? "layout.hide" : "layout.show", { id });
  }

  toggleAll(ids, allOn) {
    const cmd = allOn ? "layout.hide" : "layout.show";
    for (const id of ids) run(cmd, { id });
  }

  toggleLang() {
    setShared("control-tower.lang", isKo() ? "en" : "ko");
  }

  toggleCollapse(collapsed) {
    const next = !collapsed;
    setShared("strip-rail.collapsed", next);
    run("layout.resize", { id: RAIL_ID, px: next ? NARROW : WIDE });
  }

  finishDrag(cx) {
    const from = this.dragging;
    const over = this.over;
    this.dragging = null;
    this.over = null;
    if (from && over && from !== over) {
      const panels = this.stripPanels(layout());
      const toIdx = panels.findIndex((p) => p.id === over);
      if (toIdx >= 0) this.movePanel(from, toIdx);
    }
    cx.notify();
  }

  renderBar() {
    const t = theme();
    const tree = layout();
    const strip = findNode(tree, STRIP_ID);
    const towerNode = findNode(tree, TOWER_ID);
    const towerInStrip = Boolean(strip?.children?.some((c) => c.id === TOWER_ID));
    const stripOn = Boolean(strip && !strip.hidden);
    const towerOn = Boolean(towerNode && !towerNode.hidden && !(towerInStrip && strip?.hidden));
    const ko = isKo();
    const stop = (_e, cx) => cx.stop_propagation();

    const btn = (id, on, tip, onClick, children) =>
      h_flex()
        .id(id)
        .h(26)
        .px(7)
        .gap(4)
        .flex_none()
        .items_center()
        .rounded(6)
        .text_size(11.5)
        .bg(on ? t.selected : t.chrome)
        .text_color(on ? t.foreground : t.muted)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip(tip)
        .on_mouse_down("left", stop)
        .on_click(onClick)
        .children(children);

    return h_flex()
      .id("strip-bar-root")
      .size_full()
      .pl(8)
      .pr(4)
      .gap(4)
      .items_center()
      .bg(t.chrome)
      .border_b(1)
      .border_color(t.border)
      .child(
        btn(
          "bar-toggle-strip",
          stripOn,
          stripOn
            ? (ko ? "상단 접기 (관제탑 우측 유지)" : "Collapse top strip (keep Tower right)")
            : (ko ? "상단 펼치기" : "Expand top strip"),
          () => this.toggleTopStrip(),
          [
            div().text_size(9).text_color(stripOn ? t.accent : t.muted).child(stripOn ? "▲" : "▼"),
            div().child(ko ? "상단" : "Top"),
          ]
        )
      )
      .when(Boolean(towerNode), (el) =>
        el.child(
          btn(
            "bar-toggle-tower",
            towerOn,
            towerOn
              ? (ko ? "관제탑 숨기기" : "Hide Control Tower")
              : (ko ? "관제탑 보기" : "Show Control Tower"),
            () => this.toggleTowerFromBar(),
            [div().child(ko ? "관제탑" : "Tower")]
          )
        )
      );
  }

  render() {
    if (props()?.bar) return this.renderBar();
    const t = theme();
    const tree = layout();
    const stripNodes = this.stripPanels(tree);
    const towerNode = findNode(tree, TOWER_ID);
    const towerInStrip = stripNodes.some((n) => n.id === TOWER_ID);

    const ko = isKo();
    const labelOf = (n) => {
      const m = META[n.id];
      if (m) return { label: ko ? m.ko : m.en, short: ko ? m.shortKo : m.shortEn };
      const name = n.content?.mod ?? n.id;
      return { label: name, short: name.slice(0, 2).toUpperCase() };
    };

    // Ordered items: all panels currently in top-strip, plus control-tower at the bottom if docked right.
    const items = stripNodes.map((n, idx) => {
      const { label, short } = labelOf(n);
      return {
        id: n.id,
        label,
        short,
        on: !n.hidden,
        inStrip: true,
        stripIdx: idx,
        stripCount: stripNodes.length,
        isTower: n.id === TOWER_ID,
      };
    });

    if (!towerInStrip && towerNode) {
      const { label, short } = labelOf(towerNode);
      items.push({
        id: TOWER_ID,
        label,
        short,
        on: !towerNode.hidden,
        inStrip: false,
        stripIdx: -1,
        stripCount: stripNodes.length,
        isTower: true,
      });
    }

    const allIds = items.map((x) => x.id);
    const allOn = items.length > 0 && items.every((x) => x.on);
    const collapsed = shared("strip-rail.collapsed") === true || this.width < 72;
    const dragFromIdx = this.dragging ? stripNodes.findIndex((n) => n.id === this.dragging) : -1;

    const checkbox = (on) =>
      div()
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
        .when(on, (el) => el.child("✓"));

    const iconBtn = (id, text, tip, disabled, onClick) =>
      div()
        .id(id)
        .w(14)
        .h(16)
        .flex_none()
        .rounded(3)
        .flex()
        .items_center()
        .justify_center()
        .text_size(8.5)
        .text_color(disabled ? t.border : t.muted)
        .when(!disabled, (el) =>
          el
            .cursor_pointer()
            .hover((s) => s.bg(t.hover).text_color(t.foreground))
            .tooltip(tip)
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click((_e, cx) => {
              cx.stop_propagation();
              onClick();
            })
        )
        .child(text);

    const row = (item) => {
      if (collapsed) {
        return div()
          .id(`rail-${item.id}`)
          .w(22)
          .h(20)
          .rounded(4)
          .border(1)
          .border_color(item.on ? t.accent : t.border)
          .bg(item.on ? t.accent + "28" : t.surface)
          .flex()
          .items_center()
          .justify_center()
          .text_size(9.5)
          .font_semibold()
          .text_color(item.on ? t.foreground : t.dim)
          .cursor_pointer()
          .hover((s) => s.bg(t.hover))
          .tooltip(`${item.label} (${item.on ? (ko ? "켜짐" : "On") : (ko ? "꺼짐" : "Off")}${item.isTower ? (item.inStrip ? (ko ? " · 상단" : " · Top") : (ko ? " · 우측" : " · Right")) : ""})`)
          .on_click(() => this.togglePanel(item.id, item.on))
          .child(item.short);
      }

      const isDragging = this.dragging === item.id;
      const isOver = item.inStrip && this.dragging && this.dragging !== item.id && this.over === item.id;
      const dropBefore = isOver && dragFromIdx > item.stripIdx;
      const dropAfter = isOver && dragFromIdx < item.stripIdx;

      return div()
        .id(`rail-wrap-${item.id}`)
        .relative()
        .w_full()
        .when(item.inStrip, (el) =>
          el
            .on_mouse_move((_e, cx) => {
              if (this.dragging && this.over !== item.id) {
                this.over = item.id;
                cx.notify();
              }
            })
            .on_mouse_up("left", (_e, cx) => {
              if (this.dragging) {
                cx.stop_propagation();
                this.finishDrag(cx);
              }
            })
        )
        // Drop indicator line
        .when(dropBefore, (el) =>
          el.child(div().absolute().left(2).right(2).top(0).h(2).rounded(1).bg(t.accent))
        )
        .when(dropAfter, (el) =>
          el.child(div().absolute().left(2).right(2).bottom(0).h(2).rounded(1).bg(t.accent))
        )
        .child(
          h_flex()
            .id(`rail-${item.id}`)
            .w_full()
            .px(3)
            .py(2)
            .gap(3)
            .items_center()
            .rounded(5)
            .bg(isDragging ? t.accent + "30" : item.on ? t.selected : "#00000000")
            .when(isDragging, (el) => el.opacity(0.65))
            // Drag grip (6-dot handle) for top-strip items, or right-docked indicator for tower
            .child(
              item.inStrip
                ? div()
                    .id(`grip-${item.id}`)
                    .w(14)
                    .h(16)
                    .flex_none()
                    .rounded(3)
                    .flex()
                    .items_center()
                    .justify_center()
                    .cursor_pointer()
                    .hover((s) => s.bg(t.hover))
                    .tooltip(ko ? "끌어서 순서 변경" : "Drag to reorder")
                    .on_mouse_down("left", (_e, cx) => {
                      cx.stop_propagation();
                      this.dragging = item.id;
                      this.over = item.id;
                      cx.notify();
                    })
                    .child(
                      v_flex()
                        .gap(2)
                        .items_center()
                        .justify_center()
                        .child(h_flex().gap(2).child(div().size(2).rounded(1).bg(t.muted)).child(div().size(2).rounded(1).bg(t.muted)))
                        .child(h_flex().gap(2).child(div().size(2).rounded(1).bg(t.muted)).child(div().size(2).rounded(1).bg(t.muted)))
                        .child(h_flex().gap(2).child(div().size(2).rounded(1).bg(t.muted)).child(div().size(2).rounded(1).bg(t.muted)))
                    )
                : div()
                    .w(14)
                    .h(16)
                    .flex_none()
                    .flex()
                    .items_center()
                    .justify_center()
                    .text_size(9)
                    .text_color(t.accent)
                    .tooltip(ko ? "현재 우측 배치" : "Docked right")
                    .child("▸")
            )
            // Checkbox + label (click to toggle)
            .child(
              h_flex()
                .id(`toggle-${item.id}`)
                .flex_1()
                .min_w(0)
                .gap(4)
                .items_center()
                .cursor_pointer()
                .on_click(() => {
                  if (!this.dragging) this.togglePanel(item.id, item.on);
                })
                .child(checkbox(item.on))
                .child(
                  div()
                    .flex_1()
                    .min_w(0)
                    .truncate()
                    .text_size(11)
                    .text_color(item.on ? t.foreground : t.muted)
                    .child(item.label)
                )
            )
            // Control-tower dock switch button (top ↔ right)
            .when(item.isTower, (el) =>
              el.child(
                iconBtn(
                  "tower-dock",
                  item.inStrip ? "→" : "↑",
                  item.inStrip ? (ko ? "관제탑을 우측으로 이동" : "Move Tower to right") : (ko ? "관제탑을 상단으로 이동" : "Move Tower to top"),
                  false,
                  () => this.toggleTowerDock()
                )
              )
            )
        );
    };

    return v_flex()
      .id("strip-rail-root")
      .size_full()
      .bg(t.chrome)
      .px(collapsed ? 5 : 5)
      .py(5)
      .gap(3)
      .on_mouse_up("left", (_e, cx) => {
        if (this.dragging) this.finishDrag(cx);
      })
      .on_size_change((size, cx) => {
        if (Math.abs(size.width - this.width) > 1) {
          this.width = size.width;
          cx.notify();
        }
      })
      // Header + lang + collapse toggle
      .child(
        h_flex()
          .w_full()
          .h(18)
          .px(collapsed ? 0 : 3)
          .gap(2)
          .items_center()
          .justify_between()
          .when(!collapsed, (el) =>
            el.child(
              div()
                .flex_1()
                .min_w(0)
                .truncate()
                .text_size(10)
                .font_semibold()
                .text_color(t.dim)
                .child(ko ? "상단 창" : "Panels")
            )
          )
          .when(!collapsed, (el) =>
            el.child(
              div()
                .id("rail-lang")
                .px(4)
                .h(16)
                .flex_none()
                .rounded(3)
                .border(1)
                .border_color(t.border)
                .flex()
                .items_center()
                .justify_center()
                .text_size(9)
                .text_color(t.muted)
                .cursor_pointer()
                .hover((s) => s.bg(t.hover).text_color(t.foreground))
                .tooltip(ko ? "Switch to English" : "한국어로 전환")
                .on_click(() => this.toggleLang())
                .child(ko ? "한" : "EN")
            )
          )
          .child(
            div()
              .id("rail-collapse")
              .w(18)
              .h(18)
              .flex_none()
              .rounded(4)
              .flex()
              .items_center()
              .justify_center()
              .text_size(11)
              .text_color(t.muted)
              .cursor_pointer()
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .tooltip(collapsed ? (ko ? "메뉴 펼치기" : "Expand rail") : (ko ? "메뉴 접기" : "Collapse rail"))
              .on_click(() => this.toggleCollapse(collapsed))
              .child(collapsed ? "»" : "«")
          )
      )
      // Checkbox + reorder list
      .child(
        v_flex()
          .w_full()
          .gap(2)
          .when(collapsed, (el) => el.items_center())
          .children(items.map(row))
      )
      .child(div().flex_1())
      // Footer: toggle all on/off
      .child(
        div()
          .id("rail-all")
          .w_full()
          .h(20)
          .px(collapsed ? 0 : 4)
          .rounded(4)
          .border(1)
          .border_color(t.border)
          .bg(t.surface)
          .flex()
          .items_center()
          .justify_center()
          .text_size(10)
          .text_color(t.muted)
          .cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .tooltip(allOn ? (ko ? "모두 끄기" : "Hide all") : (ko ? "모두 켜기" : "Show all"))
          .on_click(() => this.toggleAll(allIds, allOn))
          .child(collapsed ? (allOn ? "✕" : "✓") : allOn ? (ko ? "모두 끄기" : "Hide all") : (ko ? "모두 켜기" : "Show all"))
      );
  }
}
