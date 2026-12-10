# Read this first (humans and AI agents)

<Project name>: <one or two sentences on what it is and how it is built>.

## Before you change anything
1. Read `docs/PROGRESS.md`: how far the project is, what the last build contained, what is next.
2. Check the open actions and known issues there before starting.

## How to work
- `<trunk-branch>` is the single source of truth. Start each task on a new branch from it and merge back when tested and approved.
- Only `<trunk-branch>` publishes releases. Other branches build and test only.
- Never change signing keys, secrets or release settings without the owner's approval.
- Do not rewrite or delete other people's branches or releases.

## Every push must update the progress log
The build is blocked unless `docs/PROGRESS.md` changes in the same push. Add an entry at the TOP of the Log and update "Current state" if it changed:

```
## YYYY-MM-DD - short title (who: name or agent)
- Branch:
- Changed:
- Why:
- Tested:
- Not done / known issues:
- Next:
```
