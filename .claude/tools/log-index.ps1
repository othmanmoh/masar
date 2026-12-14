<#
.SYNOPSIS
  Builds progress/index.md: a short list of every decision (D<n>) and finding (F<n>).

.DESCRIPTION
  The full log files are NOT loaded into Claude's context. Only this small index is
  (via an @ import in CLAUDE.md). So Claude knows WHAT was decided, and reads the
  detail only when it needs it.

  The index is generated, never hand-written. A hand-kept copy drifts silently.

  Usage (run from anywhere):
    powershell -NoProfile -ExecutionPolicy Bypass -File .claude/tools/log-index.ps1           # rebuild
    powershell -NoProfile -ExecutionPolicy Bypass -File .claude/tools/log-index.ps1 -Check    # exit 1 if stale, writes nothing
    powershell -NoProfile -ExecutionPolicy Bypass -File .claude/tools/log-index.ps1 -Show D3 F1 A2

  Heading format it recognises (in any of the log files):
    ### D12 - short title        (a dash, en dash, em dash or colon after the id)
  Headings inside ``` code fences are ignored.

  Read-only on every log file. Writes only progress/index.md.
#>
param(
  [switch]$Check,
  [switch]$Show,
  [Parameter(ValueFromRemainingArguments = $true)][string[]]$Ids
)
# "-Show D3 F1" and "-Show D3,F1" both work.
$Wanted = @($Ids | ForEach-Object { $_ -split '[,\s]+' } | Where-Object { $_ })

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

# Project root = two folders up from this script (.claude/tools/ -> root).
$Root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)

$Sources = @(
  'PROGRESS.md',
  'progress/decisions.md',
  'progress/findings.md',
  'progress/history.md'
)
$IndexRel = 'progress/index.md'
$IndexPath = Join-Path $Root $IndexRel

$dash = '\-:' + [char]0x2013 + [char]0x2014
$Heading = New-Object System.Text.RegularExpressions.Regex ('^(#+) *([ADF])([0-9]+) *[' + $dash + '] *(.+?) *$')
$AnyHeading = New-Object System.Text.RegularExpressions.Regex '^(#+) '
$Utf8 = New-Object System.Text.UTF8Encoding($false)

function Read-Lines([string]$path) {
  $text = [System.IO.File]::ReadAllText($path, $Utf8)
  return ,($text -replace "`r`n", "`n" -split "`n")
}

# Collect entries: kind, num, title, file, start line index, heading level.
$entries = New-Object System.Collections.ArrayList
$files = @{}
foreach ($rel in $Sources) {
  $path = Join-Path $Root $rel
  if (-not (Test-Path -LiteralPath $path)) { continue }
  $lines = Read-Lines $path
  $files[$rel] = $lines
  $inFence = $false
  for ($i = 0; $i -lt $lines.Count; $i++) {
    $line = $lines[$i].Trim()
    if ($line.StartsWith('```')) { $inFence = -not $inFence; continue }
    if ($inFence) { continue }
    $m = $Heading.Match($line)
    if ($m.Success) {
      [void]$entries.Add([pscustomobject]@{
        Kind = $m.Groups[2].Value; Num = [int]$m.Groups[3].Value; Title = $m.Groups[4].Value
        File = $rel; Line = $i; Level = $m.Groups[1].Value.Length
      })
    }
  }
}

if ($files.Count -eq 0) {
  [Console]::Error.WriteLine("FAIL: none of the log files were found under $Root")
  exit 1
}

# ---- -Show: print whole entries -------------------------------------------
if ($Show) {
  if ($Wanted.Count -eq 0) {
    [Console]::Error.WriteLine("Usage: log-index.ps1 -Show D3 F1 A2")
    exit 1
  }
  $missing = @()
  foreach ($want in $Wanted) {
    $key = $want.Trim().ToUpper()
    $e = $entries | Where-Object { ($_.Kind + $_.Num) -eq $key } | Select-Object -First 1
    if (-not $e) { $missing += $key; continue }
    $lines = $files[$e.File]
    $end = $lines.Count
    $inFence = $false
    for ($j = $e.Line + 1; $j -lt $lines.Count; $j++) {
      $t = $lines[$j].Trim()
      if ($t.StartsWith('```')) { $inFence = -not $inFence; continue }
      if ($inFence) { continue }
      $h = $AnyHeading.Match($t)
      if ($h.Success -and $h.Groups[1].Value.Length -le $e.Level) { $end = $j; break }
    }
    Write-Output ("# from " + $e.File)
    Write-Output (($lines[$e.Line..($end - 1)] -join "`n").TrimEnd())
    Write-Output ''
  }
  if ($missing.Count -gt 0) {
    [Console]::Error.WriteLine("NOT FOUND: " + ($missing -join ', '))
    exit 1
  }
  exit 0
}

# ---- Sanity checks (D and F only; A ids repeat in history when closed) -----
$df = @($entries | Where-Object { $_.Kind -ne 'A' })
$seen = @{}
foreach ($e in $df) {
  $key = $e.Kind + $e.Num
  if ($seen.ContainsKey($key)) {
    [Console]::Error.WriteLine("FAIL: $key appears twice: $($seen[$key]) and $($e.File):$($e.Line + 1)")
    exit 1
  }
  $seen[$key] = "$($e.File):$($e.Line + 1)"
}

# ---- Build the index text --------------------------------------------------
$dec = @($df | Where-Object { $_.Kind -eq 'D' } | Sort-Object Num)
$fnd = @($df | Where-Object { $_.Kind -eq 'F' } | Sort-Object Num)

$out = New-Object System.Collections.Generic.List[string]
$out.Add('# Progress index (generated)')
$out.Add('')
$out.Add('GENERATED - do not edit by hand. Rebuild with:')
$out.Add('`powershell -NoProfile -ExecutionPolicy Bypass -File .claude/tools/log-index.ps1`')
$out.Add('')
$out.Add('An index line is NOT evidence. It says an entry exists, not what it says.')
$out.Add('Read the entry before citing or acting on it: `... log-index.ps1 -Show D3`')
$out.Add('')
$out.Add(('{0} decisions, {1} findings.' -f $dec.Count, $fnd.Count))
foreach ($group in @(@('Decisions', $dec), @('Findings', $fnd))) {
  $out.Add('')
  $out.Add('## ' + $group[0])
  $out.Add('')
  if ($group[1].Count -eq 0) { $out.Add('- (none yet)'); continue }
  foreach ($e in $group[1]) {
    $out.Add(('- **{0}{1}** - {2} (`{3}`)' -f $e.Kind, $e.Num, $e.Title, $e.File))
  }
}
$new = ($out -join "`n") + "`n"

$current = $null
if (Test-Path -LiteralPath $IndexPath) { $current = [System.IO.File]::ReadAllText($IndexPath, $Utf8) -replace "`r`n", "`n" }

if ($Check) {
  if ($current -ne $new) {
    [Console]::Error.WriteLine("STALE: $IndexRel does not match the log files. Rebuild it (run without -Check).")
    exit 1
  }
  Write-Output ("OK: $IndexRel is current ({0} decisions, {1} findings)." -f $dec.Count, $fnd.Count)
  exit 0
}

if ($current -eq $new) {
  Write-Output "OK: $IndexRel already current - nothing written."
  exit 0
}
$dir = Split-Path -Parent $IndexPath
if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir | Out-Null }
$tmp = $IndexPath + '.tmp'
[System.IO.File]::WriteAllText($tmp, $new, $Utf8)
Move-Item -LiteralPath $tmp -Destination $IndexPath -Force
Write-Output ("WROTE $IndexRel - {0} decisions, {1} findings." -f $dec.Count, $fnd.Count)
