// Filtering & formatting helpers for system metrics and dev listening ports.

const DEV_PROC_RE = /^(node|bun|deno|python\d*|ruby|go|cargo|java|dotnet|vite|next|uvicorn|gunicorn|flask|php|caddy|nginx|postgres|redis-server|mongod|hugo|esbuild|wrangler|workerd|tsx|air|rails|beam\.smp|elixir)(\.exe)?$/i;
const COMMON_DEV_PORTS = new Set([3000, 3001, 3002, 4000, 4173, 4200, 4321, 5000, 5001, 5173, 5174, 5175, 5432, 6379, 8000, 8001, 8080, 8081, 8443, 8787, 8888, 9000, 9090, 9229]);
const IGNORE_PROC_RE = /^(svchost|lsass|services|wininit|spoolsv|System|Idle|herdr|hc|antigravity|agy|language_server|Code|Cursor|SearchHost|msedge|chrome|firefox|discord|slack|steam|explorer)(\.exe)?$/i;

/** Infers a readable project name from a process command line (e.g. D:\workspace\car-cast\... -> car-cast). */
export function inferProject(cmd, procName) {
  if (cmd) {
    // Look for workspace/projects/repos folder segments first.
    const ws = cmd.match(/(?:workspace|projects|repos|src|dev|code)[\\/]+([A-Za-z0-9._-]+)/i);
    if (ws && !/^(node_modules|dist|build|bin|scripts)$/i.test(ws[1])) return ws[1];
    // Next: a path segment right before node_modules.
    const nm = cmd.match(/([A-Za-z0-9._-]+)[\\/]+node_modules/i);
    if (nm) return nm[1];
  }
  return (procName || "server").replace(/\.exe$/i, "");
}

/** Keeps likely dev/app servers and drops noisy OS/IDE internal ports. */
export function filterDevPorts(rawPorts, machine) {
  const out = [];
  const seen = new Set();
  for (const p of rawPorts ?? []) {
    if (!p || !p.port || seen.has(p.port)) continue;
    const name = String(p.name ?? "").replace(/\.exe$/i, "");
    if (IGNORE_PROC_RE.test(name)) continue;
    const isDev = DEV_PROC_RE.test(name) || COMMON_DEV_PORTS.has(p.port);
    if (!isDev) continue;
    seen.add(p.port);
    out.push({
      port: Number(p.port),
      pid: Number(p.pid) || 0,
      name: name || "proc",
      project: inferProject(p.cmd ?? "", name),
      cmd: String(p.cmd ?? ""),
      machine: machine ?? null,
    });
  }
  out.sort((a, b) => a.port - b.port);
  return out;
}

/** Parses Linux remote probe output (CPU / RAM / ss -ltnp lines). */
export function parseLinuxProbe(stdout, machine) {
  const lines = (stdout ?? "").split(/\r?\n/);
  let cpu = 0;
  let ram = 0;
  const rawPorts = [];

  for (const line of lines) {
    if (line.startsWith("CPU:")) cpu = Math.max(0, Math.min(100, Math.round(Number(line.slice(4)) || 0)));
    else if (line.startsWith("RAM:")) ram = Math.max(0, Math.min(100, Math.round(Number(line.slice(4)) || 0)));
    else if (line.startsWith("PORT:")) {
      const [portStr, pidStr, name, ...rest] = line.slice(5).split("\t");
      const port = Number(portStr);
      if (port >= 1024 && port <= 49151) {
        rawPorts.push({ port, pid: Number(pidStr) || 0, name: name ?? "", cmd: rest.join("\t") });
      }
    }
  }
  return { cpu, ram, online: true, ports: filterDevPorts(rawPorts, machine) };
}
