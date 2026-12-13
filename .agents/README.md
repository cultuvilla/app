# Project agent setup

Claude Code and Codex share `../AGENTS.md` and `skills/`.
`.claude/skills` is a relative symlink to `.agents/skills`; Git stores the link,
not a second copy of the skills. Preserve symlinks when cloning on Windows.

Claude Code must be 2.1.281 or newer. Its default AGENTS.md fallback requires
that no parent/project `CLAUDE.md` or `CLAUDE.local.md` shadows it. If you keep
local Claude instructions, select `claude-md-and-agents-md` in `/config`.
Tool-specific permissions, hooks and MCP configuration remain tool-specific.

## Upstream skills

The skills `managing-plans-lifecycle` and `maintaining-decisions` are unmodified copies from
[agent-plans](https://github.com/alvaro-francisco-gil/agent-plans/tree/397e3c776df62069e9d22cfd34fbfcd9d9df505e),
version 3.1.0, commit `397e3c776df62069e9d22cfd34fbfcd9d9df505e`.
The MIT licence is in `skills/LICENSE.agent-plans`.

Refresh them with the workspace's `vendor-agent-plans.py`, never by hand, and do not fork its
instructions locally: repository-specific policy belongs in `AGENTS.md`. This copy replaces
a plans-lifecycle plugin install; if you also installed that plugin globally, disable it for
this project to avoid exposing two copies.

Shared skills link into `.agents/_shared`, a committed copy of
[agent-skills](https://github.com/ghostaff-ai/agent-skills) pinned in
`.agents/_shared/VENDORED.md`: `ship-a-feature`,
`orchestrate`, `advance-plans`, `review-ideas` and `enhance-repo`, plus the scripts `scripts/pr-land.js`,
`scripts/plans-map.js`, `scripts/agent-env.sh`, `scripts/agent-capacity.js`,
`scripts/agent-dispatch.sh`, `scripts/pr-land-bg.sh`, `scripts/ideas-review-order.js`,
`scripts/agent-auto-mode.js`, `scripts/enhance-measure.js` and the hook `.claude/hooks/guard-lander-kill.sh`. Their
repo-specific values live in `land.config.json`, `orchestrate.config.json` and
`auto-mode.json` here — never edit the copy to fit this repo; refresh it with the
workspace's `vendor-agent-skills.py`.

`auto-mode.json` is the repo's policy phrased for Claude Code's auto-mode classifier,
which never reads a repo's own settings. Install it into your user settings with
`pnpm agent:auto-mode` (preview) and `pnpm agent:auto-mode --write`; re-run after it
changes. It must stay a restatement of `AGENTS.md` § Approval and the Autonomy contract.

References: [Claude instructions](https://code.claude.com/docs/en/memory#read-agentsmd),
[Claude skills](https://code.claude.com/docs/en/skills),
[Codex skills](https://learn.chatgpt.com/docs/build-skills).
