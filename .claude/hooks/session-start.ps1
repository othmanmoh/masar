<#
  SessionStart hook.
  Whatever this script prints is added to Claude's context at the start of a session
  (also after /clear, /resume and a compaction). It prints:
    - the Status section of PROGRESS.md
    - the list of open action titles
    - a warning if progress/index.md is stale
  It also writes a small timestamp file so the Stop hook can tell what changed this session.
  It never fails the session: any error is swallowed and the script exits 0.
#>
$ErrorActionPreference = 'Stop'
try {
  [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
  $Utf8 = New-Object System.Text.UTF8Encoding($false)

  $raw = ''
  try { $raw = [Console]::In.ReadToEnd() } catch { }
  $in = $null
  if ($raw.Trim()) { try { $in = $raw | ConvertFrom-Json } catch { } }

  $root = $env:CLAUDE_PROJECT_DIR
  if (-not $root -and $in -and $in.cwd) { $root = $in.cwd }
  if (-not $root) { $root = (Get-Location).Path }

  # --- session timestamp, used by stop-reminder.ps1 ---
  $sid = 'unknown'
  if ($in -and $in.session_id) { $sid = ($in.session_id -replace '[^A-Za-z0-9_-]', '') }
  $state = Join-Path $root '.claude/state'
  if (-not (Test-Path -LiteralPath $state)) { New-Item -ItemType Directory -Path $state | Out-Null }
  $stamp = Join-Path $state ($sid + '.start')
  if (-not (Test-Path -LiteralPath $stamp)) { Set-Content -LiteralPath $stamp -Value (Get-Date -Format o) }
  # tidy stamps older than 14 days
  Get-ChildItem -LiteralPath $state -File -ErrorAction SilentlyContinue |
    Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-14) } |
    Remove-Item -Force -ErrorAction SilentlyContinue

  # --- print Status + open actions from PROGRESS.md ---
  $progress = Join-Path $root 'PROGRESS.md'
  if (-not (Test-Path -LiteralPath $progress)) { exit 0 }
  $lines = ([System.IO.File]::ReadAllText($progress, $Utf8) -replace "`r`n", "`n") -split "`n"

  $status = New-Object System.Collections.Generic.List[string]
  $open = New-Object System.Collections.Generic.List[string]
  $section = ''
  foreach ($l in $lines) {
    if ($l -match '^## ') {
      if ($l -match '^## Status') { $section = 'status' }
      elseif ($l -match '^## Open actions') { $section = 'open' }
      else { $section = '' }
    }
    if ($section -eq 'open' -and $l -match '^### Closed') { $section = '' }
    if ($section -eq 'status') { $status.Add($l) }
    if ($section -eq 'open' -and $l -match '^### (A[0-9]+.*)$') { $open.Add('- ' + $Matches[1]) }
  }

  $text = New-Object System.Text.StringBuilder
  [void]$text.AppendLine('[Auto-loaded by the SessionStart hook from PROGRESS.md. This is the last recorded state, not verified state.]')
  [void]$text.AppendLine('')
  [void]$text.AppendLine(($status -join "`n").Trim())
  [void]$text.AppendLine('')
  [void]$text.AppendLine(('## Open actions ({0}) - titles only, details in PROGRESS.md' -f $open.Count))
  if ($open.Count -eq 0) { [void]$text.AppendLine('- (none)') } else { [void]$text.AppendLine(($open -join "`n")) }

  # --- stale index? ---
  $tool = Join-Path $root '.claude/tools/log-index.ps1'
  if (Test-Path -LiteralPath $tool) {
    # PowerShell 5.1 turns a child's stderr into a fatal error under 'Stop', so relax it here.
    $ErrorActionPreference = 'Continue'
    $msg = (& powershell -NoProfile -ExecutionPolicy Bypass -File $tool -Check 2>&1 |
      ForEach-Object { if ($_ -is [System.Management.Automation.ErrorRecord]) { $_.Exception.Message } else { [string]$_ } } |
      Where-Object { $_.Trim() } | Select-Object -First 1)
    $code = $LASTEXITCODE
    $ErrorActionPreference = 'Stop'
    if ($code -ne 0) {
      [void]$text.AppendLine('')
      [void]$text.AppendLine('WARNING from the progress index tool: ' + $msg)
      [void]$text.AppendLine('Tell the user, and offer to fix it (.claude/tools/log-index.ps1).')
    }
  }

  $out = $text.ToString()
  if ($out.Length -gt 9000) { $out = $out.Substring(0, 9000) + "`n[...cut - read PROGRESS.md for the rest]" }
  Write-Output $out
} catch {
  # Never block a session because of this hook.
}
exit 0
