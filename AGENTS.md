# Session continuity rules (follow in every session)

You may be cut off at any time (usage limit, crash, timeout). Another agent
must be able to continue from exactly where you stopped. Treat the repo as the
only memory that survives.

## At the start of every session
1. Read HANDOFF.md in the repo root before doing anything else.
2. Run `git branch -a` and `git log --oneline -15`, and check open PRs.
3. If HANDOFF.md exists, continue from its "Next steps". Do NOT redo work
   marked Done and do NOT re-investigate things listed under Findings.
4. If it does not exist, create it from the template below, then begin.

## While working
- Work on a dedicated branch (never main). Name it after the task.
- Open a draft PR early so progress is visible on GitHub.
- After EVERY completed step: commit with a clear message, push immediately,
  and update HANDOFF.md in the same commit.
- Update HANDOFF.md BEFORE starting any long or risky step, noting what you
  are about to do.
- Write down findings and decisions, not just code (for example: "branch X
  already fixes HDRI rotation, don't duplicate").
- Never leave edits uncommitted for more than a few minutes.

## If you sense you may be cut off
Immediately commit and push everything, and update HANDOFF.md with the exact
next step, even if the work is half-finished (mark it WIP).