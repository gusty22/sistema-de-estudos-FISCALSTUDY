param(
    [ValidateRange(1024,65535)][int]$Port=18080,
    [ValidateRange(1024,65535)][int]$FrontendPort=15173
)
$ErrorActionPreference='Stop'
$projectRoot=(Resolve-Path -LiteralPath (Split-Path -Parent $PSScriptRoot)).Path
$runRoot=Join-Path $projectRoot ('target/isolated-runs/'+(Get-Date -Format 'yyyyMMdd-HHmmss')+'-'+[guid]::NewGuid().ToString('N').Substring(0,8))
$runPath=[System.IO.Path]::GetFullPath($runRoot)
$allowedPath=[System.IO.Path]::GetFullPath((Join-Path $projectRoot 'target'))+[System.IO.Path]::DirectorySeparatorChar
if(-not $runPath.StartsWith($allowedPath,[System.StringComparison]::OrdinalIgnoreCase)){throw 'Invalid isolated run path'}
New-Item -ItemType Directory -Path $runPath -Force | Out-Null
try {
    if(-not (Test-Path -LiteralPath $runPath -PathType Container)){throw 'Directory was not created'}
    [System.IO.File]::WriteAllText((Join-Path $runPath '.synthetic-run'),'AUTOMATED_TEST')
} catch { throw ('Unable to write isolated data directory. Check filesystem/OneDrive permissions; personal data must not be used as fallback. '+$_.Exception.Message) }
$env:FISCALSTUDY_PROJECT_ROOT=$projectRoot
$env:FISCALSTUDY_DATA_DIR=$runPath
$env:FISCALSTUDY_PORT=[string]$Port
$env:FISCALSTUDY_BIND='127.0.0.1'
$env:FISCALSTUDY_ANKI_NETWORK_ALLOWED='false'
$env:FISCALSTUDY_ALLOWED_ORIGINS='http://127.0.0.1:'+$FrontendPort+',http://localhost:'+$FrontendPort
$env:SPRING_PROFILES_ACTIVE='isolated'
# JSON has higher precedence than inherited datasource/directory/origin environment overrides.
$env:SPRING_APPLICATION_JSON=@{
    server=@{address='127.0.0.1';port=$Port}
    spring=@{profiles=@{active='isolated'};datasource=@{url=('jdbc:sqlite:'+(Join-Path $runPath 'fiscalstudy.db'))}}
    fiscalstudy=@{
        'project-root'=$projectRoot;'data-dir'=$runPath
        'staging-db'=(Join-Path $runPath 'staging.db');'analytics-dir'=(Join-Path $runPath 'analytics')
        'acervo-root'=(Join-Path $runPath 'materials');'event-origin'='AUTOMATED_TEST'
        anki=@{'network-allowed'=$false;enabled=$false;'auto-sync-enabled'=$false;'cloud-sync-enabled'=$false}
        security=@{'allowed-origins'=$env:FISCALSTUDY_ALLOWED_ORIGINS}
    }
} | ConvertTo-Json -Depth 6 -Compress
Write-Host ('Disposable data: '+$runPath)
Write-Host ('API: http://127.0.0.1:'+$Port)
Write-Host ('UI: node scripts/start-isolated-frontend.mjs '+$Port+' '+$FrontendPort)
& node (Join-Path $PSScriptRoot 'validate-backend.cjs') '-DskipTests' 'spring-boot:run'
exit $LASTEXITCODE
