// System & Dev Ports: CPU/RAM for local PC + connected remote machines, plus active dev ports
// labeled with project name and machine badge, with one-click Open and Kill.

import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { exec, machines, appHome, theme, checking, shared } from "herdr";
import { filterDevPorts, parseLinuxProbe } from "./parse.js";
import { gripHandle, withStripDrop, isInTopStrip, isKo } from "./strip-drag.js";

const POLL_MS = 30_000;
const LITE_POLL_MS = 60_000;
const SPIN = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

// POSIX-sh / mawk-compatible Linux probe: CPU (0.2s /proc/stat delta), RAM (/proc/meminfo), listening TCP ports.
const LINUX_PROBE = [
  'read _ a1 b1 c1 d1 _ < /proc/stat; sleep 0.2; read _ a2 b2 c2 d2 _ < /proc/stat;',
  'tot=$(( (a2-a1)+(b2-b1)+(c2-c1)+(d2-d1) )); idle=$(( d2-d1 ));',
  'if [ "$tot" -gt 0 ]; then echo "CPU:$(( (tot-idle)*100/tot ))"; else echo "CPU:0"; fi;',
  'awk \'/MemTotal/{t=$2} /MemAvailable/{a=$2} END{if(t>0) printf "RAM:%d\\n", (t-a)*100/t; else print "RAM:0"}\' /proc/meminfo;',
  'ss -ltnp 2>/dev/null | awk \'NR>1{n=split($4,a,":"); port=a[n]+0; if(port<1024 || port>49151) next; pid=""; name=""; if(match($0,/pid=[0-9]+/)) pid=substr($0,RSTART+4,RLENGTH-4); if(match($0,/"[^"]+"/)) name=substr($0,RSTART+1,RLENGTH-2); printf "%d\\t%s\\t%s\\n", port, pid, name}\' | while IFS="$(printf \'\\t\')" read -r port pid name; do',
  '  cmd=""; if [ -n "$pid" ] && [ -r "/proc/$pid/cmdline" ]; then cmd=$(tr \'\\0\' \' \' < "/proc/$pid/cmdline" | head -c 200); fi;',
  '  printf "PORT:%s\\t%s\\t%s\\t%s\\n" "$port" "$pid" "$name" "$cmd";',
  'done; true',
].join(" ");

function metricColor(t, pct) {
  if (pct >= 85) return t.blocked;
  if (pct >= 65) return t.working;
  return t.done;
}

function miniStat(t, label, stat) {
  if (!stat) {
    return h_flex()
      .flex_none()
      .gap(4)
      .items_center()
      .text_size(10)
      .text_color(t.dim)
      .child(`${label} …`);
  }
  if (!stat.online) {
    return h_flex()
      .flex_none()
      .gap(4)
      .items_center()
      .text_size(10)
      .text_color(t.dim)
      .child(div().size(6).rounded(3).bg(t.dim))
      .child(`${label} off`);
  }
  return h_flex()
    .flex_none()
    .gap(5)
    .items_center()
    .text_size(10)
    .tooltip(`${label} · CPU ${stat.cpu}% · RAM ${stat.ram}%`)
    .child(div().size(6).rounded(3).bg(t.done))
    .child(div().font_medium().text_color(t.foreground).child(label))
    .child(div().text_color(t.dim).child("C"))
    .child(div().text_color(metricColor(t, stat.cpu)).child(`${stat.cpu}%`))
    .child(div().text_color(t.dim).child("R"))
    .child(div().text_color(metricColor(t, stat.ram)).child(`${stat.ram}%`));
}

export default class SysPorts extends View {
  init(_props, cx) {
    this.stats = {}; // "PC" or machine name -> { cpu, ram, online }
    this.ports = []; // [{ port, pid, name, project, cmd, machine }]
    this.busy = false;
    this.manualBusy = false;
    this.lastRun = 0;
    this.killing = new Set();

    if (checking()) return;

    this.refresh(cx);
    cx.timer.every(POLL_MS, (cx) => this.refresh(cx));
  }

  refresh(cx, { manual = false } = {}) {
    if (this.busy) return;
    const now = Date.now();
    if (!manual && shared("herdr-office.lite") && now - this.lastRun < LITE_POLL_MS - 1000) return;
    this.lastRun = now;
    this.busy = true;
    this.manualBusy = manual;
    if (manual) cx.notify();

    const remotes = machines()
      .filter((m) => m.name && m.layout === "ready")
      .map((m) => m.name);

    cx.spawn(async (cx) => {
      try {
        const script = `${appHome()}/mods/sys-ports/probe-win.ps1`;
        const localTask = exec(
          "powershell",
          ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script],
          { timeout: 8000 },
        )
          .then((res) => {
            if (res.code !== 0 || !res.stdout) return null;
            const obj = JSON.parse(res.stdout.trim());
            return {
              cpu: obj.cpu ?? 0,
              ram: obj.ram ?? 0,
              online: true,
              ports: filterDevPorts(obj.ports, null),
            };
          })
          .catch(() => null);

        const remoteTasks = remotes.map((name) =>
          exec("sh", ["-c", LINUX_PROBE], { on: name, timeout: 8000 })
            .then((res) => (res.code === 0 ? { name, data: parseLinuxProbe(res.stdout, name) } : { name, data: { online: false, ports: [] } }))
            .catch(() => ({ name, data: { online: false, ports: [] } })),
        );

        const [localData, ...remoteResults] = await Promise.all([localTask, ...remoteTasks]);

        const nextStats = {};
        const nextPorts = [];
        if (localData) {
          nextStats.PC = { cpu: localData.cpu, ram: localData.ram, online: true };
          nextPorts.push(...localData.ports);
        }
        for (const r of remoteResults) {
          nextStats[r.name] = { cpu: r.data.cpu ?? 0, ram: r.data.ram ?? 0, online: Boolean(r.data.online) };
          nextPorts.push(...(r.data.ports ?? []));
        }
        this.stats = nextStats;
        this.ports = nextPorts;
      } finally {
        this.busy = false;
        this.manualBusy = false;
        cx.notify();
      }
    });
  }

  openPort(port) {
    exec("cmd", ["/c", "start", "", `http://localhost:${port}`], { timeout: 5000 }).catch(() => {});
  }

  killPort(cx, p) {
    if (!p.pid) return;
    const key = `${p.machine ?? "local"}:${p.pid}`;
    if (this.killing.has(key)) return;
    this.killing.add(key);
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        if (p.machine) {
          await exec("kill", [String(p.pid)], { on: p.machine, timeout: 5000 });
        } else {
          await exec("taskkill", ["/PID", String(p.pid), "/F"], { timeout: 5000 });
        }
      } catch {
        // ignore
      } finally {
        this.killing.delete(key);
        this.refresh(cx);
      }
    });
  }

  render(cx) {
    const t = theme();
    const machineNames = Object.keys(this.stats);
    const statEls = machineNames.length > 0
      ? machineNames.map((n) => miniStat(t, n, this.stats[n]))
      : [miniStat(t, "PC", null)];

    const portRows = this.ports.map((p) => {
      const k = `${p.machine ?? "local"}:${p.port}`;
      const killKey = `${p.machine ?? "local"}:${p.pid}`;
      const busyKill = this.killing.has(killKey);
      const badge = p.machine ?? "PC";
      const tip = `${badge} · :${p.port} · ${p.name} (PID ${p.pid})${p.cmd ? `\n${p.cmd}` : ""}`;

      return h_flex()
        .id(`sp-${k}`)
        .h(22)
        .px(8)
        .gap(6)
        .items_center()
        .rounded(4)
        .hover((s) => s.bg(t.hover))
        .tooltip(tip)
        .child(div().w(44).flex_none().text_size(11).font_semibold().text_color(t.accent).child(`:${p.port}`))
        .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.foreground).child(p.project))
        .child(
          div()
            .flex_none()
            .px(4)
            .h(15)
            .flex()
            .items_center()
            .rounded(3)
            .bg(t.raised)
            .text_size(9)
            .text_color(p.machine ? t.working : t.muted)
            .child(badge),
        )
        .when(!p.machine, (el) =>
          el.child(
            div()
              .id(`sp-open-${k}`)
              .w(18)
              .h(18)
              .flex()
              .items_center()
              .justify_center()
              .rounded(4)
              .text_size(11)
              .text_color(t.muted)
              .cursor_pointer()
              .hover((s) => s.bg(t.raised).text_color(t.foreground))
              .tooltip(`http://localhost:${p.port} 열기`)
              .on_click(() => this.openPort(p.port))
              .child("↗"),
          ),
        )
        .when(p.pid > 0, (el) =>
          el.child(
            div()
              .id(`sp-kill-${k}`)
              .w(18)
              .h(18)
              .flex()
              .items_center()
              .justify_center()
              .rounded(4)
              .text_size(11)
              .text_color(busyKill ? t.dim : t.blocked)
              .cursor_pointer()
              .hover((s) => s.bg(t.raised))
              .tooltip(`프로세스 종료 (PID ${p.pid})`)
              .on_click((_e, cx) => this.killPort(cx, p))
              .child(busyKill ? "…" : "×"),
          ),
        );
    });

    const ko = isKo();
    const inStrip = isInTopStrip("sys-ports");
    const root = v_flex()
      .id("sys-ports")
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
          .when(inStrip, (el) => el.child(gripHandle(t, "sys-ports")))
          .child(div().flex_none().text_size(11.5).font_semibold().text_color(t.foreground).child(ko ? "시스템" : "System"))
          .children(statEls)
          .child(div().flex_1())
          .child(
            div()
              .id("sp-refresh")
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
              .tooltip(ko ? "시스템/포트 새로고침" : "Refresh system & ports")
              .on_click((_e, cx) => this.refresh(cx, { manual: true }))
              .when(this.manualBusy, (el) => el.frames(SPIN, 100))
              .when(!this.manualBusy, (el) => el.child("↻")),
          ),
      )
      .child(
        this.ports.length === 0
          ? div().flex_1().flex().items_center().justify_center().text_size(11).text_color(t.dim).child(ko ? "열려 있는 Dev 포트 없음" : "No open dev ports")
          : v_flex().id("sp-list").flex_1().min_h(0).px(2).py(4).overflow_y_scrollbar().children(portRows),
      );
    return inStrip ? withStripDrop(root, t, "sys-ports", this) : root;
  }
}
