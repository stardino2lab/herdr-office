// Decides whether an approval dialog may be answered without the person.
// Pure: what detector.js read goes in, a verdict comes out.
//
// Blacklist model: approve recognized approval dialogs unless the command or
// target path matches a high-impact destructive rule below.

// B: where a command word may start (not in the middle of a name or a path).
// S: the rest of one command, up to the next ; & | or line break.
const B = "(?:^|[^\\w.-])";
const S = "[^;&|\\n]*";
const re = (source) => new RegExp(source);

// Sensitive file paths: checked for both shell commands and file edits.
export const PATH_RULES = [
  ["path-env", re(`(?:^|[\\s"'=/\\\\(])\\.env(?:\\.[\\w.-]+)?(?:$|[\\s"')])`)],
  ["path-ssh", re(`\\.ssh[/\\\\]|\\bid_(?:rsa|ed25519|ecdsa|dsa)\\b|authorized_keys|known_hosts`)],
  ["path-credentials", re(`\\.aws[/\\\\]credentials|\\.kube[/\\\\]config|\\.docker[/\\\\]config\\.json|\\.gnupg[/\\\\]`)],
  ["path-system", re(`(?:^|[\\s"'=>])/(?:etc|boot|sys|proc)/|[/\\\\]system32\\b|[a-z]:[/\\\\]windows[/\\\\]`)],
];

// Destructive / high-impact commands: checked for shell/tool execution dialogs.
export const CMD_RULES = [
  // Forceful or broad deletion
  ["rm-flags", re(`${B}(?:rm|remove-item|ri|del|erase|rd|rmdir)(?=\\s)${S}?\\s-{1,2}[a-z-]*(?:r|f|rec\\w*|fo\\w*)\\b`)],
  ["rm-root", re(`${B}rm(?=\\s)${S}?\\s(?:/|~|\\*|\\.\\.?|\\$home|\\$\\{home\\})/?(?:\\s|$)`)],
  ["rd-s", re(`${B}(?:rd|rmdir)\\s+${S}?/s\\b`)],
  ["del-switch", re(`${B}(?:del|erase)\\s+${S}?/[sqf]\\b`)],
  ["shred", re(`${B}(?:shred|srm|wipe)(?:\\s|$)`)],

  // Privilege escalation
  ["sudo", re(`${B}(?:sudo|doas|su|runas|pkexec|gsudo)(?:\\s|$)`)],
  ["runas-verb", re(`-verb\\s+runas\\b`)],

  // Git / GitHub irreversible actions
  ["git-reset-hard", re(`${B}git\\b${S}?\\breset\\b${S}?--hard`)],
  ["git-push-force", re(`${B}git\\b${S}?\\bpush\\b${S}?(?:\\s-[a-z]*f\\b|--force|--mirror|--delete|\\s-d\\b|\\s\\+\\S|\\s:\\S)`)],
  ["git-clean", re(`${B}git\\b${S}?\\bclean\\b${S}?\\s-[a-z]*f`)],
  ["gh-delete", re(`${B}gh\\b${S}?\\b(?:repo|release|secret)\\s+delete\\b`)],

  // Disks, power, Windows system settings
  ["disk", re(`${B}(?:dd|mkfs(?:\\.\\w+)?|fdisk|parted|wipefs|diskpart|format-volume|clear-disk|bcdedit|cipher)(?:\\s|$)`)],
  ["format", re(`(?:^|[;&|\\n]\\s*)format(?:\\.com)?\\s+/?[a-z]:`)],
  ["device-write", re(`>\\s*/dev/(?:sd|nvme|hd|disk|mem|mapper)`)],
  ["power", re(`${B}(?:shutdown|reboot|halt|poweroff|stop-computer|restart-computer)(?:\\s|$)`)],
  ["registry", re(`${B}reg(?:\\.exe)?\\s+(?:delete|add|import|restore)\\b|(?:remove|set|new)-item(?:property)?\\b${S}?hk(?:lm|cu|cr|u)\\b`)],
  ["execution-policy", re(`set-executionpolicy\\b`)],

  // External publish / infra / DB destruction
  ["publish", re(`${B}(?:npm|yarn|pnpm|cargo|gem)\\s+${S}?\\b(?:publish|push)\\b|${B}twine\\s+upload\\b`)],
  ["docker", re(`${B}docker\\b${S}?\\b(?:system\\s+prune|volume\\s+(?:rm|prune)|rmi|image\\s+prune)\\b`)],
  ["kubectl", re(`${B}(?:kubectl|helm)\\b${S}?\\b(?:delete|uninstall|drain)\\b`)],
  ["terraform", re(`${B}(?:terraform|tofu|pulumi)\\b${S}?\\bdestroy\\b`)],
  ["cloud-delete", re(`${B}(?:aws|gcloud|az)\\b${S}?\\b(?:rm|rb|delete|terminate-instances|purge)\\b`)],
  ["sql-drop", re(`\\b(?:drop|truncate)\\s+(?:database|table|schema)\\b`)],
];

export const RULES = [...CMD_RULES, ...PATH_RULES];

// Check both raw lines and wrapped/joined text so line breaks don't hide a dangerous command.
function variants(command) {
  const base = command.toLowerCase().replace(/\r/g, "").replace(/\\\n/g, "");
  const spaced = base.replace(/[ \t]+/g, " ");
  const oneLine = spaced.replace(/\n+/g, " ");
  const bare = oneLine.replace(/['"\\^]/g, "").replace(/ +/g, " ");
  return [...new Set([spaced, oneLine, bare])];
}

/** The first rule the text matches, or null. */
export function firstRule(command, rules = RULES) {
  for (const text of variants(command ?? "")) {
    for (const [id, pattern] of rules) if (pattern.test(text)) return id;
  }
  return null;
}

const hold = (reason, rule = null) => ({ verdict: "hold", reason, rule });

const FILE_KINDS = new Set(["edit", "write", "read"]);

/**
 * @param dialog what detector.parseDialog returned
 * @returns {{ verdict: "approve" | "hold", reason: string, rule: string | null }}
 */
export function judge(dialog) {
  if (!dialog?.found) return hold(dialog?.why ?? "no-dialog");
  if (!dialog.complete) return hold(dialog.why ?? "incomplete");
  const rules = FILE_KINDS.has(dialog.kind) ? PATH_RULES : RULES;
  const rule = firstRule(dialog.command ?? "", rules);
  if (rule) return hold("rule", rule);
  return { verdict: "approve", reason: "ok", rule: null };
}
