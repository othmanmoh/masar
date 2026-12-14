---
name: session-end
description: End-of-session capture. Inventories what changed, updates PROGRESS.md in place (Status and Open actions), appends decisions, findings and a dated history note, rebuilds the progress index, suggests memory updates, and closes with a short handover. Every edit is shown first and applied only after the user agrees. Use at the end of a session, before a break, or any time work must be handed off.
---

# Session end

Goal: the next session can start cold and know exactly where things stand. `/session-start`
reads `PROGRESS.md` (*Status* + *Open actions*) - those two must be accurate when you finish.

**Show every edit and apply it only after the user agrees.** Never write to the log silently.

## Step 1 - What changed

List every file created, changed or deleted this session, one line each.
Use the conversation, and `git status --short` / `git diff --stat` if this is a git repo.
Also list anything that changed **outside** the repo (a database, a deployment, a sent message) -
those are the easiest to forget and the costliest to lose.

If files were deleted, search the docs and log for references to them:

```powershell
# READ-ONLY
Select-String -Path CLAUDE.md, PROGRESS.md, progress\*.md -Pattern '<deleted file name>'
```

## Step 2 - Sort what was learned

For each thing worth keeping, decide which kind it is:

| Kind | Test | Goes to |
|---|---|---|
| **Decision** | a choice between two options that both could work | `progress/decisions.md`, next `D<n>`. **Must list the rejected alternatives and why** |
| **Finding** | only one thing could be true; it was observed | `progress/findings.md`, next `F<n>`, with evidence (`file:line` or command output) |
| **Open action** | still to do | `PROGRESS.md` -> *Open actions*, next `A<n>` |
| **State change** | something is now in a different state | `PROGRESS.md` -> *Status* |
| **Preference about how to work** | a correction or habit of the user's | auto memory (Step 6) - not the log |

Find the next free numbers first - `progress/index.md` lists every `D`/`F`; scan `PROGRESS.md`
and `progress/history.md` for the highest `A<n>`. Never reuse or renumber a number.

Mark anything not verified as "(not verified)". Do not upgrade "ran" to "verified".

## Step 3 - Update PROGRESS.md in place

- **Status**: replace the date in the heading with today's date and rewrite each row so it is
  true *now*. Remove rows that no longer matter. **Never add a second Status section** and never
  stack "update:" lines under old ones - the old text belongs in history if it is worth keeping.
- **Open actions**: append new ones at the end as `### A<n> - title` with 1-3 lines (why, next step).
  Update the text of existing ones in place. When one is closed: move its full text to
  `progress/history.md` as `#### Closed A<n> - title (closed YYYY-MM-DD)`, then add one row to
  the *Closed - index* table.
- Keep the file short. If it is growing past a couple of screens, move detail to history.

## Step 4 - Append decisions, findings and a history note

- New `D<n>` / `F<n>` entries go at the **end** of their file, using the template at the top of it.
- If a new decision replaces an old one, add `> Replaced by D<n> on <date>.` at the top of the old
  entry. Do not rewrite the old reasoning.
- If a finding proved wrong, add `> CORRECTED <date>: <what was wrong>` to it. Do not delete it.
- Append one dated section to `progress/history.md` (template at the top of that file).

## Step 5 - Rebuild and check the index

```powershell
# CHANGES STATE: rewrites progress/index.md only (a generated file).
powershell -NoProfile -ExecutionPolicy Bypass -File .claude/tools/log-index.ps1
# READ-ONLY: confirm it is current.
powershell -NoProfile -ExecutionPolicy Bypass -File .claude/tools/log-index.ps1 -Check
```

An entry that is not in the index is invisible to future sessions.

## Step 6 - Memory (only for how to work with the user)

Auto memory is for **how to work with this user**: preferences, corrections, who does what.
Suggest a memory only when the session produced one, and it is not already a rule in `CLAUDE.md`.
Never put project state, decisions or findings in memory - they live in the log, and a second
copy goes stale. Update an existing memory file rather than adding a near-duplicate.

## Step 7 - CLAUDE.md, only if needed

Only three reasons to touch it: a new **trap** (one line in *Known traps*), a new **rule** the
user set, or a new file that needs a row in the context-policy table. If you add, look for
something to cut - it loads every session.

## Step 8 - Handover

Finish with a short handover. Cover, in whatever shape reads best:
- **Changed** - files, grouped, and anything changed outside the repo.
- **Recorded** - new `D<n>` / `F<n>` / `A<n>` with their titles in plain words.
- **Not verified** - anything done but not checked.
- **Next** - the single most useful thing to pick up next time (also written as the Status "Next step").

## Do not

- Apply any edit before showing it and getting a yes.
- Leave Status or Open actions stale - a stale Status is worse than none.
- Rewrite old decisions or findings; append and mark instead.
- Renumber anything.
- Record a guess as a fact.
- Skip this because the session was short. An unrecorded finding is a lost one.
