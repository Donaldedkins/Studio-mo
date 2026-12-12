# Agent governance (read; obey)

Repo state is the shared memory. Local/unpushed work is lost to other agents.

## START
1. Read `HANDOFF.md` + latest relevant `WORKLOG.md` entries only.
2. Check current branch, status, recent commits and related open PRs.
3. Source may live on feature branches; check open PRs before assuming main is current.
4. Verify handoff's last commit against branch tip; inspect actual diffs.
5. Resume its single Next action. Never redo Done/findings or overwrite others.

## RULES
- Never work on `main`; use task branch + early draft PR.
- Before risky work: record intent/files/recovery point in HANDOFF + WORKLOG.
- Log meaningful milestones, decisions, failures, tests and touched paths; include UTC, branch, result, commit SHA and next action when known. Append; never erase history. No secrets.
- After each coherent unit: inspect diff, run relevant tests, commit + push WIP to task branch; update both records with SHA/results. Do not log every trivial action or reread unchanged history.
- Before stopping/cutoff: push recoverable WIP; set HANDOFF status (Done/WIP/Blocked), verified commit, tests, risks and exactly one next action. If push fails, state what remains local-only.
- Next agent verifies repo state before resuming; if records conflict, stop and document discrepancy.
- No system can recover edits that never reached persistent storage. Frequent pushed checkpoints minimize loss.

## LOG FORMAT
`UTC | branch | paths | action/result | tests | commit | next`
