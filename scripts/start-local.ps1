param(
    [ValidateSet('doctor','prepare','start','stop')][string]$Action = 'doctor',
    [string]$Config,
    [switch]$InstallFrontend,
    [switch]$AuthorizePersonal
)
$ErrorActionPreference = 'Stop'
$candidates = @($env:FISCALSTUDY_PYTHON,
    "$env:LOCALAPPDATA\Programs\Python\Python313\python.exe",
    "$env:LOCALAPPDATA\Programs\Python\Python312\python.exe")
$found = Get-Command python -ErrorAction SilentlyContinue
if ($found) { $candidates += $found.Source }
$selectedPython = $null
foreach ($candidate in ($candidates | Where-Object { $_ } | Select-Object -Unique)) {
    if (!(Test-Path -LiteralPath $candidate) -or $candidate -like '*WindowsApps*') { continue }
    & $candidate -c 'import fitz,sqlite3' 2>$null
    if ($LASTEXITCODE -eq 0) { $selectedPython = $candidate; break }
}
if (!$selectedPython) { throw 'Python com PyMuPDF não encontrado. Configure FISCALSTUDY_PYTHON com o executável existente.' }
$arguments = @((Join-Path $PSScriptRoot 'local_runtime.py'), $Action)
if ($Config) { $arguments += @('--config', $Config) }
if ($InstallFrontend) { $arguments += '--install-frontend' }
if ($AuthorizePersonal) { $arguments += '--authorize-personal' }
& $selectedPython @arguments
exit $LASTEXITCODE
