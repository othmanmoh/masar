<#
  PreCompact hook. Runs just before Claude Code summarises (compacts) the conversation,
  whether you typed /compact or it happened automatically.
  Whatever this prints becomes extra instructions for that summary, so the things the
  progress log needs are not lost in the squeeze.
#>
$ErrorActionPreference = 'Stop'
try {
  $raw = ''
  try { $raw = [Console]::In.ReadToEnd() } catch { }
  $in = $null
  if ($raw.Trim()) { try { $in = $raw | ConvertFrom-Json } catch { } }

  $root = $env:CLAUDE_PROJECT_DIR
  if (-not $root -and $in -and $in.cwd) { $root = $in.cwd }

  $logged = 'unknown'
  if ($root -and $in -and $in.session_id) {
    $sid = ($in.session_id -replace '[^A-Za-z0-9_-]', '')
    $stamp = Join-Path $root ".claude/state/$sid.start"
    $progress = Join-Path $root 'PROGRESS.md'
    if ((Test-Path -LiteralPath $stamp) -and (Test-Path -LiteralPath $progress)) {
      if ((Get-Item -LiteralPath $progress).LastWriteTime -gt (Get-Item -LiteralPath $stamp).LastWriteTime) { $logged = 'yes' } else { $logged = 'no' }
    }
  }

  Write-Output @"
When writing the summary, keep these in full, even if it costs other detail:
1. Every decision made this session, with the alternatives that were rejected and why.
2. Every finding (how something actually behaves) with its evidence: file:line or command output.
3. Every open item or next step that was mentioned but not finished.
4. The list of files created, changed or deleted.
5. What was verified versus what was only assumed.
Has PROGRESS.md been updated this session? $logged. If not 'yes', end the summary with:
"PROGRESS.md not yet updated - offer /session-end."
"@
} catch { }
exit 0
