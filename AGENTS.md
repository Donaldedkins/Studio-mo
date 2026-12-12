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

## Durable recovery and live operation logging

The repository is the shared recovery record. Local editor state, terminal history,
unstaged files, unpushed commits, and chat history are NOT available to the next
agent unless explicitly persisted.

### Required records
- Keep `HANDOFF.md` current: goal, active branch/PR, exact files changed, current
  status (Done / WIP / Blocked), last verified commit, tests run and results, known
  risks, and one precise next action.
- Maintain root `WORKLOG.md` as a chronological operation log. Record each
  meaningful action as it happens: timestamp (UTC), agent/session if known,
  branch, files touched, what changed or was inspected, command/tool or operation
  performed, result, commit SHA when available, and the next action. Record failed
  attempts and their errors too. Never silently rewrite or erase earlier entries;
  append a correction or follow-up entry.
- For code work, record the intent and affected paths before editing, then record
  the result immediately after each meaningful edit/test. Do not copy secrets,
  tokens, private keys, or credentials into either log.

### Checkpoint protocol
1. Before a risky/long operation, append a WORKLOG entry and update HANDOFF with
   the intended operation, expected files, and recovery point.
2. After each coherent change, inspect the diff, run the relevant checks, then
   commit and push the WIP checkpoint to the task branch. Update HANDOFF and
   WORKLOG with the commit SHA and test outcome. Do not wait for a feature to be
   finished before checkpointing.
3. If the change is incomplete, label it `WIP`; describe what is incomplete and
   how to resume. A WIP checkpoint is preferable to losing work, but do not push
   broken changes to protected/release branches.
4. If a tool or environment cannot commit/push, save the patch or changed files
   to an accessible persistent repository location/branch if possible, and state
   clearly what remains only in local state. Never claim uncommitted work is safe.
5. Before stopping, append a final log entry and leave HANDOFF with the exact
   next command/action, branch, relevant paths, and known blockers.

### Recovery procedure for the next agent
1. Read `HANDOFF.md` and the latest entries in `WORKLOG.md` first.
2. Check the named branch, latest commit, working tree, and related open PRs.
3. Compare the recorded last verified commit with the branch tip. Inspect any
   uncheckpointed changes that are actually present; do not assume they exist.
4. Resume from the stated next action. Do not repeat completed work or overwrite
   another agent's changes. If the record conflicts with repository state, stop
   and document the discrepancy before proceeding.

### Hard limitation
No agent can preserve edits that exist only in a crashed or terminated local
workspace. Frequent pushed WIP checkpoints are the protection against that loss.
