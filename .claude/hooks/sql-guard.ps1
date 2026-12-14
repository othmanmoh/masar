<#
  PreToolUse hook for shell commands (Bash and PowerShell tools).
  If a command looks like it changes or deletes data, Claude Code stops and asks you first,
  even if the command is on an allow list. It also looks inside any .sql file the command
  names (for example  psql -f load.sql  or  sqlcmd -i fix.sql).
  It never blocks on its own: the worst case is one extra "Allow?" prompt.
#>
$Pattern = '(?is)\b(' +
  'DROP\s+(TABLE|VIEW|SCHEMA|DATABASE|INDEX|PARTITION|MATERIALIZED)' +
  '|TRUNCATE(\s+TABLE)?\s+[\w\."\[\]`]' +
  '|DELETE\s+FROM' +
  '|UPDATE\s+[\w\."\[\]`]+\s+SET' +
  '|INSERT\s+(INTO|OVERWRITE)' +
  '|MERGE\s+INTO' +
  '|ALTER\s+(TABLE|VIEW|SCHEMA|DATABASE)' +
  '|CREATE\s+(OR\s+REPLACE\s+)?(TABLE|VIEW|SCHEMA|DATABASE)' +
  '|GRANT\s|REVOKE\s' +
  ')'

$ErrorActionPreference = 'Stop'
try {
  $raw = ''
  try { $raw = [Console]::In.ReadToEnd() } catch { }
  if (-not $raw.Trim()) { exit 0 }
  $in = $raw | ConvertFrom-Json
  $cmd = [string]$in.tool_input.command
  if (-not $cmd) { exit 0 }

  $hit = $null
  $m = [regex]::Match($cmd, $Pattern)
  if ($m.Success) { $hit = $m.Value }

  if (-not $hit) {
    # Look inside .sql files named in the command.
    $base = $env:CLAUDE_PROJECT_DIR
    if (-not $base -and $in.cwd) { $base = $in.cwd }
    foreach ($fm in [regex]::Matches($cmd, '[^\s"''<>|]+\.sql\b')) {
      $p = $fm.Value
      if (-not [System.IO.Path]::IsPathRooted($p) -and $base) { $p = Join-Path $base $p }
      if (Test-Path -LiteralPath $p -PathType Leaf) {
        $m2 = [regex]::Match([System.IO.File]::ReadAllText($p), $Pattern)
        if ($m2.Success) { $hit = $m2.Value + ' (inside ' + $fm.Value + ')'; break }
      }
    }
  }
  if (-not $hit) { exit 0 }

  $hit = ($hit -replace '\s+', ' ')
  $out = @{
    hookSpecificOutput = @{
      hookEventName = 'PreToolUse'
      permissionDecision = 'ask'
      permissionDecisionReason = "SQL guard: this command may change or delete data ('$hit'). Check the target before allowing."
    }
  }
  $out | ConvertTo-Json -Compress -Depth 4 | Write-Output
} catch {
  # On any error, fall back to the normal permission rules.
}
exit 0
