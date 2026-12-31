# Windows only. Opens the installed app the way a person does: from the Start menu, with
# no test settings and no special flags. The other tests start it with both.
$ErrorActionPreference = 'Stop'
function Windows { @(Get-Process Braid -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 }) }
function WaitForWindow($what) {
  foreach ($i in 1..40) { if ((Windows).Count -eq 1) { "ok: $what"; return }; Start-Sleep -Milliseconds 500 }
  Get-Content "$env:APPDATA/Braid/error.log" -ErrorAction SilentlyContinue
  throw "no window: $what"
}
function CloseIt {
  foreach ($try in 1..2) {
    $asked = (Windows) | ForEach-Object { "$($_.Id) '$($_.MainWindowTitle)' took it: $($_.CloseMainWindow())" }
    foreach ($i in 1..30) { if (-not (Get-Process Braid -ErrorAction SilentlyContinue)) { if ($try -gt 1) { '::warning::Braid closed only when asked a second time' }; return }; Start-Sleep -Milliseconds 500 }
    # Write down what is there, to tell a request that got lost from a Braid that hangs
    Write-Host "still open after request ${try}: $asked"
    Get-Process Braid | Format-Table Id, Responding, MainWindowHandle, MainWindowTitle, StartTime | Out-String | Write-Host
    Get-CimInstance Win32_Process -Filter "Name='Braid.exe'" | ForEach-Object { Write-Host $_.CommandLine.Substring(0, [Math]::Min(160, $_.CommandLine.Length)) }
    Get-Content "$env:APPDATA/Braid/error.log" -ErrorAction SilentlyContinue | Write-Host
  }
  Get-Process Braid -ErrorAction SilentlyContinue | Stop-Process -Force # or the tests after this one fail too
  throw 'it did not close'
}
$link = Get-ChildItem "$env:APPDATA/Microsoft/Windows/Start Menu/Programs" -Recurse -Filter 'Braid.lnk' | Select-Object -First 1
if (-not $link) { throw 'no Start menu entry' }
Start-Process $link.FullName; WaitForWindow 'first start'
Start-Process $link.FullName; Start-Sleep 3; WaitForWindow 'started twice: still one window'
CloseIt
Start-Process $link.FullName; WaitForWindow 'start again'
CloseIt
# The window was last on a screen that is gone
$file = "$env:APPDATA/Braid/settings.json"
$s = Get-Content $file -Raw | ConvertFrom-Json
$s.bounds = @{ x = 9000; y = 5000; width = 1200; height = 820 }
$s | ConvertTo-Json -Depth 9 | Set-Content $file -Encoding utf8NoBOM
Start-Process $link.FullName; WaitForWindow 'window was on a missing screen'
CloseIt
$x = (Get-Content $file -Raw | ConvertFrom-Json).bounds.x
if ($x -gt 5000) { throw "the window stayed off screen at $x" }
'Normal start passed'
