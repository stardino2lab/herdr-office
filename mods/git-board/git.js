// Pure parser for `git status --porcelain=v2 --branch`.

export function parseStatusV2(stdout) {
  let branch = "";
  let ahead = 0;
  let behind = 0;
  let modified = 0;
  let untracked = 0;
  const files = [];

  for (const raw of (stdout ?? "").split(/\r?\n/)) {
    if (!raw) continue;
    if (raw.startsWith("# branch.head ")) {
      branch = raw.slice("# branch.head ".length).trim();
    } else if (raw.startsWith("# branch.ab ")) {
      const m = raw.match(/\+(\d+)\s+-(\d+)/);
      if (m) {
        ahead = Number(m[1]);
        behind = Number(m[2]);
      }
    } else if (raw.startsWith("? ")) {
      untracked++;
      if (files.length < 6) files.push(`+ ${raw.slice(2).trim()}`);
    } else if (raw.startsWith("1 ") || raw.startsWith("2 ") || raw.startsWith("u ")) {
      modified++;
      if (files.length < 6) {
        const parts = raw.split(" ");
        const path = raw.startsWith("2 ") ? parts.slice(9).join(" ").split("\t")[0] : parts.slice(8).join(" ");
        files.push(`~ ${path}`);
      }
    }
  }

  const dirty = modified > 0 || untracked > 0;
  const urgent = dirty || ahead > 0 || behind > 0;
  return { branch, ahead, behind, modified, untracked, dirty, urgent, files };
}
