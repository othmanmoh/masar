<#
  Stop hook. Runs every time Claude finishes a reply.
  It asks Claude to offer /session-end ONCE per session, and only when all of these hold:
    - the session is at least $MinMinutes old
    - some project file changed since the session started
    - PROGRESS.md did NOT change since the session started
  Otherwise it does nothing. It checks stop_hook_active so it can never loop.
#>
$MinMinutes = 20   # raise this if the reminder comes too early

# Folders whose changes don't count as "work" (logs, tooling, caches).
$Skip = @('.git', '.claude', 'progress', 'node_modules', '.venv', 'venv', '__pycache__',
          '.ipynb_checkpoints', '.idea', '.vscode', 'dist', 'build', 'target', '.pytest_cache')
$MaxFiles = 20000  # stop scanning after this many files, to stay fast on big folders

$ErrorActionPreference = 'Stop'
try {
  $raw = ''
  try { $raw = [Console]::In.ReadToEnd() } catch { }
  if (-not $raw.Trim()) { exit 0 }
  $in = $raw | ConvertFrom-Json
  if ($in.stop_hook_active) { exit 0 }

  $root = $env:CLAUDE_PROJECT_DIR
  if (-not $root -and $in.cwd) { $root = $in.cwd }
  if (-not $root) { exit 0 }

  $sid = ($in.session_id -replace '[^A-Za-z0-9_-]', '')
  if (-not $sid) { exit 0 }
  $state = Join-Path $root '.claude/state'
  $stamp = Join-Path $state ($sid + '.start')
  $marker = Join-Path $state ($sid + '.reminded')
  if (-not (Test-Path -LiteralPath $stamp)) { exit 0 }   # no baseline: SessionStart hook did not run
  if (Test-Path -LiteralPath $marker) { exit 0 }         # already reminded once

  $start = (Get-Item -LiteralPath $stamp).LastWriteTime
  if (((Get-Date) - $start).TotalMinutes -lt $MinMinutes) { exit 0 }

  $progress = Join-Path $root 'PROGRESS.md'
  if ((Test-Path -LiteralPath $progress) -and (Get-Item -LiteralPath $progress).LastWriteTime -gt $start) { exit 0 }

  # Walk the project, pruning skipped folders, and stop at the first changed file.
  $found = $null
  $count = 0
  $rootInfo = New-Object System.IO.DirectoryInfo $root
  $stack = New-Object System.Collections.Stack
  $stack.Push($rootInfo)
  while ($stack.Count -gt 0 -and -not $found -and $count -lt $MaxFiles) {
    $dir = $stack.Pop()
    try {
      foreach ($f in $dir.EnumerateFiles()) {
        $count++
        if ($f.LastWriteTime -gt $start) { $found = $f.FullName; break }
      }
      if ($found) { break }
      foreach ($d in $dir.EnumerateDirectories()) {
        if ($Skip -notcontains $d.Name) { $stack.Push($d) }
      }
    } catch { }
  }
  if (-not $found) { exit 0 }

  Set-Content -LiteralPath $marker -Value (Get-Date -Format o)
  $rel = $found
  $base = $rootInfo.FullName.TrimEnd('\', '/')
  if ($found.StartsWith($base, [System.StringComparison]::OrdinalIgnoreCase)) { $rel = $found.Substring($base.Length).TrimStart('\', '/') }
  $reason = "Reminder from the Stop hook (shown once per session): project files changed this session " +
            "(for example $rel) but PROGRESS.md has not been updated. In one short line, tell the user " +
            "and offer to run /session-end. Do not edit any log file unless they say yes."
  @{ decision = 'block'; reason = $reason } | ConvertTo-Json -Compress | Write-Output
} catch {
  # Never trap Claude because of this hook.
}
exit 0
