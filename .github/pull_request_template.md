<!--
Pull request template. Copy to .github/pull_request_template.md.
GitHub also accepts pull_request_template.md at the repo root, docs/pull_request_template.md,
or .github/PULL_REQUEST_TEMPLATE/pull_request_template.md.
Keep it short enough that people actually fill it in.

Before filling this in: run scripts/commit-context.sh --base <default-branch> and read
references/research.md. "Why" comes from an issue, a reproduction, or a failing test — not
from what would read well. Delete these guidance comments before opening the PR.
-->

## What

<One paragraph describing the change. What does the repository do differently after this
merges? Name the observable behavior, not the files you touched.>

## Why

<The problem this solves and the tradeoff taken. What was wrong or missing before, and what
the evidence is — the issue, the reproduction, the failing test, or the measurement.>

Closes #<issue-number>

<!-- No issue? Delete the line above and reference the change the other way instead:
     "Refs: <sha>" for the commit this builds on, or name the observable behavior the
     reviewer can reproduce. Do not ship the literal placeholder. -->

## How to test

```bash
<exact commands a reviewer runs — the same ones you ran yourself>
```

Expected: <what they should see>.

<!-- If a step could not run here (paid service, GPU, private registry), say which one and
why, instead of dropping it. An untested step stated plainly beats a checklist tick that
lies. -->

## Screenshots

<!-- When the change is visible in a UI. Delete otherwise. -->

| Before | After |
|---|---|
| <image> | <image> |

## Notes for review

<!-- Migrations, breaking changes, follow-ups, and what was deliberately not done. -->

- [ ] Breaking change — described under Notes and marked `!` in the title
- [ ] Requires a migration or config change
- [ ] Follow-up work tracked in #<issue>

## Checklist

- [ ] Commits follow Conventional Commits
- [ ] **Research done before writing this** — `scripts/commit-context.sh --base <default-branch>` was run
      and the "Why" above comes from what it showed, not from what would read well
- [ ] The `type:` matches the evidence: `fix:` only if I can point at a failing test, a
      reproduction, an issue, or the commit that introduced the defect
- [ ] Tests added or updated, and they pass locally
- [ ] Documentation updated (README / docs/) where behavior changed
- [ ] Every number or performance claim has a method or a link behind it
- [ ] Nothing described here is unverified; limitations are stated under Notes
- [ ] No secrets, credentials, or large binaries in the diff
- [ ] `.env.example` updated if a new variable was added
