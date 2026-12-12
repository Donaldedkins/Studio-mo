# Agent governance (read; obey)

Repo + Git history are shared memory. Local/unpushed work is not recoverable by other agents.

## START
1. Read `HANDOFF.md` first.
2. Check branch, working-tree status, recent commits and related open PRs; confirm the handoff branch is current.
3. Check feature branches/PRs before assuming `main` contains current source.
4. Inspect only diffs/files needed for the single `Next action`.
5. Resume that action; do not repeat verified findings or overwrite another agent's work.

## RULES
- Use a task branch, never `main`; open/update a draft PR early.
- `HANDOFF.md` is the sole mutable continuity record. Git commits/messages are the operation history; do not maintain a duplicate worklog.
- Update HANDOFF before risky work (intent, paths, recovery point) and after each meaningful milestone (result, tests, risks, exactly one next action).
- For each coherent unit: inspect diff, run relevant tests, commit and push code + updated HANDOFF together. Push WIP checkpoints before long operations or stopping.
- Do not log trivial actions, duplicate commit hashes, or repeat unchanged findings. Never store secrets.
- Before stopping: push recoverable work and leave HANDOFF accurate. If push fails, state exactly what remains local-only.
- A new agent verifies branch tip and repository state before resuming; resolve conflicting state before editing.
- No instruction can recover edits that never reached GitHub; frequent coherent pushes minimize loss.

## HANDOFF FORMAT
Goal | Branch/PR | Status | Verified state | Findings | Next action (one) | Tests
