---
name: session-start
description: Start-of-session orientation. Reads CLAUDE.md and PROGRESS.md, checks the progress index, reports where the project stands (status, open actions, what is verified vs only last known), then asks for the session goal and confirms scope. Writes nothing. Use at the start of a working session, or whenever you need to re-establish where things stand.
---

# Session start

Orientation only. **Do not write or edit any file** until the user has stated a goal and
agreed the scope.

## Step 1 - Read the context

1. `CLAUDE.md` - read it even if you think you know it; it changes.
2. `PROGRESS.md` - **read it whole.** The SessionStart hook only injected its Status section.
   It is kept small on purpose so it can be read in one go.
3. Do **not** read `progress/decisions.md`, `progress/findings.md` or `progress/history.md` whole.
   Their titles are in `progress/index.md` (already loaded). Read only the entries an open action
   cites:

   ```powershell
   # READ-ONLY
   powershell -NoProfile -ExecutionPolicy Bypass -File .claude/tools/log-index.ps1 -Show D3 F1
   ```

## Step 2 - Quick health checks (all read-only)

```powershell
# READ-ONLY. Is the index in step with the log files?
powershell -NoProfile -ExecutionPolicy Bypass -File .claude/tools/log-index.ps1 -Check
# READ-ONLY. Uncommitted work left from last time (skip if not a git repo).
git status --short
```

Flag it when:
- the index is stale -> offer to rebuild it (that is the only write you may offer here);
- the Status date is old, or Status mentions work that `git status` / the files contradict;
- there are uncommitted changes that no open action explains.

## Step 3 - Report

Cover this content; choose the shape that reads best (table, short list, or prose):

- **Where things stand** - one line per Status row. Say clearly that this is *last recorded*
  state, not verified now. Keep "done", "deployed" and "verified" apart - write whichever is true.
- **Open actions** - how many, and the one that blocks the most (by its `A<n>` number and title).
- **Warnings** - stale index, contradictions, leftover changes.
- **Next step** recorded last time, if any.

Explain any project term or `D<n>`/`F<n>`/`A<n>` code in a few words the first time.
Keep it short: this is orientation, not a summary of the whole log.

## Step 4 - Ask for the goal

If the user has not already said, ask: **"What's the goal for this session?"**
Do not pick the goal from the open actions yourself. Offer them only if asked.

## Step 5 - Confirm scope

Once the goal is clear, state and get agreement on:
- which files are in scope;
- anything that changes state outside the repo (databases, deployments, sending anything);
- what is off limits (see *Files you must not hand-edit* in `CLAUDE.md`).

Start work only after the user confirms.

## Do not

- Edit or write any file during this skill (except rebuilding the index if the user agrees).
- Say something is done, deployed or verified unless `PROGRESS.md` records it or the user says so.
- Re-investigate something a finding already records - cite it instead.
- Run any command that changes state.
