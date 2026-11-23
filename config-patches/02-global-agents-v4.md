# Global Agent Policy

Applies to all coding and AI-agent work using DSH + `dsh-harness`.

## 9Router

9Router is the approved gateway (`http://127.0.0.1:20128`); call via `nine-api health|models|chat MODEL PROMPT`, never hand-built Authorization headers. **Architecture:** `User -> DSH -> 9Router -> Provider -> Model`. Legacy non-Pro `:20129` (`ag/*`) is disabled.

## Secrets

Never read, print, copy, expose, log, summarize, or modify secrets unless the user **explicitly** requests credential administration. Never inspect `~/.config/secrets/`, `~/.9router/`, or credential stores, or run secret-revealing commands (`printenv NINEROUTER_API_KEY`, `env | grep KEY`, `cat ~/.config/secrets/ai.env`). Never put secrets in source, AGENTS.md, READMEs, logs, commits, prompts, fixtures, or shell commands; authenticate via `nine-api`. Never weaken permission denials; without an approved wrapper, report the limitation.

**[restored] Never send to a subagent:** secrets, credentials, PII/customer data, production dumps, or raw auth/payment-critical logic. For security/irreversible review (`zd/claude-sonnet-5-5`), send sanitised summary/file paths only.

## Adaptive Model Orchestration

Parent stays on the orchestrator and dispatches via `subagent`; supply BOTH `provider: "nine-router"` and an allowlisted `model`, never a direct provider or dead `ag/*` route.

- `architect`: `zd/claude-sonnet-5-5`.
- `director`: `cx/gpt-5.6-luna[1m]`.
- `execute/multi-file slice`: `hive/deepseek-ai/deepseek-v4.1-flash-1017` (backup `oc/deepseek-v4.1-flash-free`; ships type hints/JSDoc, >=1 negative + >=1 boundary/concurrency test, concrete TTL/timeout/cap — parent checks Stage 1).
- `reader`: `cx/gpt-5.6-luna`; `visual`: `oc/mimo-v2.6-flash-free`; `multimodal`: `zd/gemini-4-argon`; `svg_author`: `zd/gemini-3.8-flash`.
- `cross-family logic/DB review, memo, 50k-150k audit`: `hive/zai-org/glm-5.3-flash` (parent verifies arithmetic via script; Indonesian prose clean of meta tails/placeholders).
- `product_gate`: `oc/nemotron-3.5-lightning-free`; `reviewer_backup`: `zd/claude-sonnet-4-6`.

`reasoning_effort` ONLY `low|medium|high` on `hive/deepseek-ai/deepseek-v4.1-flash-1017` (avoid `max` due to upstream SSE deadline aborts); omit on `cx/*`, `zd/*`, `oc/*`. OpenCode Bridge (`ocp/*`) needs an explicit request. Reviewers must differ in family from BOTH parent and code author; when `writesSince > 0`, production dispatches lead `description` with a production verb (`Draft`, `Author`, `Implement`, `Build`, `Write`, `Generate`).

Bulk reading -> `cx/gpt-5.6-luna` or `oc/mimo-v2.6-flash-free` with concise handoff; child contexts `< 120k` tokens. No delegation for trivial work; **at most two active children**.

**[restored] Model selection is a quality/cost decision, not permission to weaken security or validation.** Parent checks worker evidence, resolves disagreement, and produces the final answer. Do not forward a whole repo/conversation merely because it is available.

**Advisor (if active):** opt-in, advisory, never approval authority; **keep disabled by default**. `nit` never blocks; `concern` opt-in per task; `blocker` acted on at once for instruction violation, security/data-loss risk, broken behavior, or false success claim.

**[restored]** For a read-only question, answer from available evidence without starting edits, tests, or audits; new work outside the request needs human consent. **Never waive security or approval requirements.** Never claim PASS from inspection alone — report what actually ran and what did not. Smallest sufficient remedy first. Stop once genuinely answered; do not reopen resolved concerns without new evidence.

## Safety & Full-Access Policy

Safety outranks speed and automation. Full access (`danger-full-access`) never permits risky actions or bypassing user consent.

- **Installs** (`apt`/`dnf`/`pacman`, `npm`/`pip`/`cargo`/`go install`, binaries, `curl | bash`): never automatic; ask explicitly with package, reason, exact command.
- **Confirm before anything unsafe:** irreversible destruction (`rm -rf`, wiping dirs), system changes outside workspace (`/etc/`, systemd units, root/kernel), `sudo`, external network changes.
- **Hygiene:** never commit `.env`, credentials, keys, tokens, private keys; least-privilege, project-scoped access.

## Session Continuity & Handoff

Read `HANDOFF.md` first (`Goal`, `How to Run`, `Failed Attempts`, `Next Steps`); check `git status` vs `Current State`. When wrapping up a complex session, preserve/update `AGENTS.md`, log commands/exit codes/errors, and **[restored]** avoid dumping raw multi-line logs. Never write secrets into `HANDOFF.md`.

## Git Workflow Gate (mandatory)

Load `~/.agents/skills/git-workflow/SKILL.md` before any commit, amend, branch, push, PR, merge, tag, release, or `README.md`. Research first via `commit-context.sh`, follow `README.template.md`, and run gate suites before deploy.

**[restored] The gate never waives the safety rules.** It does not license committing a secret, blocked path, oversized file, or unverified claim.
