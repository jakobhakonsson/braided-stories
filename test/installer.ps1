# Windows only. Runs the installer the way a person does, with its window, over a Braid that is
# already there, and looks at what it wrote down.
param([string]$Setup)
$ErrorActionPreference = 'Stop'
$log = "$env:APPDATA/Braid/error.log"
function Lines { if (Test-Path $log) { @(Get-Content $log | Where-Object { $_ -match ' installer ' }) } else { @() } }
$folder = Split-Path $env:BRAID_APP
Set-Content "$folder/marker.txt" 'from the installation before'
$before = (Lines).Count
Start-Process $Setup
for ($i = 0; $i -lt 120 -and -not (Get-Process Braid -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 }); $i++) { Start-Sleep 1 }
$new = @(Lines | Select-Object -Skip $before); $new
if ($i -ge 120) { throw 'Braid did not open by itself' }
if (Test-Path "$folder/marker.txt") { throw 'the old files are still there' }
if ($new[0] -notmatch 'started$' -or $new[-1] -notmatch 'finished$') { throw 'the steps are not in the log' }
"ok: installed with its window, and Braid opened after $i s"
Get-Process Braid | ForEach-Object { [void]$_.CloseMainWindow() }
foreach ($i in 1..30) { if (-not (Get-Process Braid -ErrorAction SilentlyContinue)) { break }; Start-Sleep 1 }

# Another installer that never ended
$key = Get-ChildItem HKCU:/Software | Where-Object { $_.GetValue('InstallLocation') -eq $folder } | Select-Object -First 1
$mutex = [Threading.Mutex]::new($true, (Split-Path $key.Name -Leaf))
$p = Start-Process $Setup -ArgumentList '/S' -Wait -PassThru
$mutex.ReleaseMutex(); $mutex.Dispose()
(Lines)[-1]
if ($p.ExitCode -ne 2 -or (Lines)[-1] -notmatch 'another installer of Braid is still running') { throw "not reported: exit code $($p.ExitCode)" }
'Installer passed'
