# Kiro capabilities relevant to Green Ledger

Source: public pages at kiro.dev, fetched during this audit. The pages carry "Page updated" dates, quoted where available. Docs describe the current release. The Kiro version installed or used by the maintainers is UNVERIFIED: nothing in the repository records it (`.kiro/` holds only `specs/` and `steering/`).

Labels: DOCUMENTED (stated on the cited page), REPO-EVIDENCE (seen in this repo), UNVERIFIED (not determinable).

| Capability | Documented behaviour | Source | Repo status | Implication for Stage B |
|---|---|---|---|---|
| Specs | Three files per spec: `requirements.md` (or `bugfix.md`), `design.md`, `tasks.md`. Requirements-first or design-first. Task dependency waves run concurrently | [Specs](https://kiro.dev/docs/specs/) | REPO-EVIDENCE: two specs follow this layout (`.kiro/specs/*/{requirements,design,tasks}.md`) | Put the Green Ledger spec at `.kiro/specs/green-ledger/` in the same three-file layout. Not created in Stage A. |
| Steering | Markdown in `.kiro/steering/` (workspace) or `~/.kiro/steering/` (global). Workspace wins on conflict. Foundation files `product.md`, `tech.md`, `structure.md`. AGENTS.md is supported on IDE, CLI, Web, Mobile. Custom agents do not include steering automatically | [Steering](https://kiro.dev/docs/steering/) | REPO-EVIDENCE: one file, `.kiro/steering/aws-agent-toolkit.md`. No `AGENTS.md`, no foundation files | Stage B could add an `AGENTS.md` or a steering file carrying the claim-labelling rules. Needs owner approval. |
| Hooks | JSON files in `.kiro/hooks/*.json`, `version: "v1"`, triggers such as `PostFileSave`, `PreToolUse`, `Stop`. Actions: shell command or agent prompt. `PreToolUse` can gate operations. Web: listed as supported. Page updated 2026-11-15 | [Hooks](https://kiro.dev/docs/hooks/) | NOT FOUND: no `.kiro/hooks/` | A `PreToolUse` or file-save hook could block edits to claim copy lacking a label. Optional. |
| Permissions | `permissions.yaml` with capabilities (`fs_read`, `fs_write`, `shell`, `web_fetch`, `mcp`, ...), effects `deny > ask > allow > evaluate`, glob matching. Workspace file lives under `~/.kiro/workspace-roots/<hash>/`, not in the repo. On Web the YAML model does not apply (sandboxed, approves by default) | [Permissions](https://kiro.dev/docs/permissions/) | UNVERIFIED: user-level files are outside the repo | Permissions cannot be shipped through git. Stage A read-only status is enforced by instruction only, not by a verified permission rule. |
| `.kiroignore` | gitignore syntax, workspace and global (`~/.kiro/settings/kiroignore`). IDE and CLI V3 only. Web: "not available yet". The IDE needs `kiroAgent.agentIgnoreFiles` to include `.kiroignore` | [Kiroignore](https://kiro.dev/docs/kiroignore/) | NOT FOUND: no `.kiroignore` | This session runs on Web (sandbox), so a `.kiroignore` would not protect it. Secrets protection relies on `.gitignore` and the guard scripts (`scripts/block_inline_secrets.py` exists). |
| Checkpoints | A checkpoint is created per prompt. Restore reverts files the agent edited with built-in tools and discards later context. Edits made by bash commands or MCP tools are not tracked | [Checkpoints](https://kiro.dev/docs/checkpoints/) | n/a | Do not treat checkpoints as a safety net for shell-made changes. Use git. |
| Skills, powers, sub-agents, MCP, compaction | Listed on the docs index | [Docs index](https://kiro.dev/docs/) (updated 2026-11-20) | `.kiro/steering/aws-agent-toolkit.md:6-8` refers to an AWS MCP Server | Detail pages not fetched. Behaviour beyond the index is UNVERIFIED. |

## Gaps in this verification

- Installed Kiro version for IDE, CLI or Web: UNVERIFIED.
- Pages fetched in truncated mode (first 8 KB). The Steering and Permissions pages were cut mid-content, so later sections (inclusion modes detail, further permission examples) were not read.
- Hook trigger list was not fetched (the Hooks page defers to a separate "Hook types" page).
- Whether `.kiro/steering/aws-agent-toolkit.md` rules are in effect in a given session is UNVERIFIED. Its own text defers to project instructions (`:4-5`), and none exist.

## Rules the repo already imposes (REPO-EVIDENCE)

From `.kiro/steering/aws-agent-toolkit.md`:

- Describe live behaviour only from what the runtime uses, not drafts or descriptions (`:22-25`).
- Label unconfirmed causes unverified (`:26-28`).
- Never read secret values with `get-secret-value` (`:51-56`).
- No em dashes in AWS resource names or descriptions (`:36-37`).

These match the Stage A labelling scheme (LIVE/PARTIAL/PROPOSED/UNVERIFIED) and carry into Stage B.
