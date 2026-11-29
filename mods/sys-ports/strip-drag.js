// Shared drag-and-drop reordering & ko/en language helper for panels inside `top-strip`.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { layout, run, shared, setShared } from "herdr";

const DRAG_KEY = "top-strip.drag";
const STRIP_ID = "top-strip";
const RAIL_ID = "strip-rail";

export function isKo() {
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
  for (const c of node.children ?? []) {
    const f = findNode(c, id);
    if (f) return f;
  }
  return null;
}

export function isInTopStrip(myId) {
  const strip = findNode(layout(), STRIP_ID);
  return Boolean(strip?.children?.some((c) => c.id === myId));
}

export function moveInStrip(fromId, toId) {
  const tree = layout();
  if (!tree) return;
  const next = JSON.parse(JSON.stringify(tree));
  const strip = findNode(next, STRIP_ID);
  if (!strip?.children) return;
  const railIdx = strip.children.findIndex((c) => c.id === RAIL_ID);
  const panels = strip.children.filter((c) => c.id !== RAIL_ID);
  const fromIdx = panels.findIndex((c) => c.id === fromId);
  const toIdx = panels.findIndex((c) => c.id === toId);
  if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return;
  const [moved] = panels.splice(fromIdx, 1);
  panels.splice(toIdx, 0, moved);
  const rail = railIdx >= 0 ? [strip.children[railIdx]] : [];
  strip.children = [...rail, ...panels];
  run("layout.set", { layout: next });
}

export function gripHandle(t, myId, opts = {}) {
  const dragging = shared(DRAG_KEY) === myId;
  const dotColor = opts.dotColor ?? (dragging ? t.accent : t.muted);
  const dot = () => div().size(2).rounded(1).bg(dotColor);
  return div()
    .id(`hdr-grip-${myId}`)
    .w(16)
    .h(18)
    .flex_none()
    .rounded(4)
    .flex()
    .items_center()
    .justify_center()
    .when(Boolean(opts.bg), (el) => el.bg(opts.bg))
    .when(dragging, (el) => el.bg(t.accent + "38"))
    .cursor_pointer()
    .hover((s) => s.bg(opts.hoverBg ?? t.hover))
    .tooltip(isKo() ? "끌어서 창 순서 변경" : "Drag to reorder panel")
    .on_mouse_down("left", (_e, cx) => {
      cx.stop_propagation();
      setShared(DRAG_KEY, dragging ? null : myId);
    })
    .child(
      v_flex()
        .gap(2)
        .items_center()
        .justify_center()
        .child(h_flex().gap(2).child(dot()).child(dot()))
        .child(h_flex().gap(2).child(dot()).child(dot()))
        .child(h_flex().gap(2).child(dot()).child(dot()))
    );
}

export function withStripDrop(el, t, myId, state) {
  const dragFrom = shared(DRAG_KEY);
  const isSelf = dragFrom === myId;
  const isTarget = Boolean(dragFrom && !isSelf);
  const over = isTarget && Boolean(state.dropOver);
  return el
    .relative()
    .when(isSelf, (e) => e.opacity(0.72))
    .on_hover((h, cx) => {
      if (state.dropOver !== h) {
        state.dropOver = h;
        if (shared(DRAG_KEY)) cx.notify();
      }
    })
    .on_mouse_up("left", (_e, cx) => {
      const from = shared(DRAG_KEY);
      if (!from) return;
      if (from !== myId) moveInStrip(from, myId);
      setShared(DRAG_KEY, null);
      state.dropOver = false;
      cx.notify();
    })
    .when(over, (e) =>
      e
        .child(div().absolute().left(0).top(0).bottom(0).w(3).bg(t.accent))
        .child(div().absolute().left(0).top(0).right(0).bottom(0).bg(t.accent + "18"))
    );
}
