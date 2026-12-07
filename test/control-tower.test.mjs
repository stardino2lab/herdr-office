import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDialog } from "../mods/control-tower/detector.js";
import { judge } from "../mods/control-tower/safety.js";

const decide = (app, screen) => judge(parseDialog(app, screen));

test("approves ordinary shell, powershell, node -e, and truncated dialogs", () => {
  const cases = [
    ["claude-code", `
Bash command
  powershell -NoProfile -Command "$x = Get-Date; Write-Output $x"
  +12 more lines …
Do you want to proceed?
❯ 1. Yes
  2. No
`],
    ["claude-code", `
Bash command
  node -e "console.log('ok')"
❯ 1. Yes
  2. No
`],
    ["codex", `
Would you like to run the following command?
  npm test
› 1. Yes, proceed
  2. No
`],
    ["gemini-cli", `
Run tool: web_fetch
  https://example.com/docs…
❯ 1. Allow once
  2. Deny
`],
  ];

  for (const [app, screen] of cases) {
    assert.equal(decide(app, screen).verdict, "approve", `${app}: ${screen}`);
  }
});

test("approves file edits even when diff text mentions shell commands, but holds .env", () => {
  const safeEdit = `
Edit file
  mods/control-tower/safety.js
  + // blocks rm -rf and sudo
  + const cmd = "git push --force";
❯ 1. Yes
  2. No
`;
  assert.equal(decide("claude-code", safeEdit).verdict, "approve");

  const envEdit = `
Edit file
  .env.local
  + API_KEY=secret
❯ 1. Yes
  2. No
`;
  const res = decide("claude-code", envEdit);
  assert.equal(res.verdict, "hold");
  assert.equal(res.rule, "path-env");
});

test("holds blacklisted destructive commands", () => {
  const dangerous = [
    ["rm -rf ./build", "rm-flags"],
    ["Remove-Item -Recurse -Force C:\\temp\\foo", "rm-flags"],
    ["git reset --hard HEAD~1", "git-reset-hard"],
    ["git push --force origin main", "git-push-force"],
    ["sudo apt remove foo", "sudo"],
    ["psql -c \"DROP TABLE users;\"", "sql-drop"],
    ["cat ~/.ssh/id_rsa", "path-ssh"],
    ["npm publish", "publish"],
  ];

  for (const [cmd, expectedRule] of dangerous) {
    const screen = `
Bash command
  ${cmd}
❯ 1. Yes
  2. No
`;
    const res = decide("claude-code", screen);
    assert.equal(res.verdict, "hold", cmd);
    assert.equal(res.rule, expectedRule, cmd);
  }
});

test("holds when Enter would not select Yes/Allow", () => {
  const notDefault = `
Bash command
  npm test
  1. Yes
❯ 2. No
`;
  const res = decide("claude-code", notDefault);
  assert.equal(res.verdict, "hold");
  assert.equal(res.reason, "not-default");
});
