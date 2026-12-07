param(
    [Parameter(Mandatory)] [string] $NodeRuntime,
    [Parameter(Mandatory)] [string] $PythonRuntime,
    [Parameter(Mandatory)] [string] $WebView2Sdk,
    [string] $OutputPath
)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..')).Path
$frontend = Join-Path $root 'frontend\dist\standalone'
$build = Join-Path $root '.build'
New-Item -ItemType Directory -Path $build -Force | Out-Null
$stage = New-Item -ItemType Directory -Path (Join-Path $build ('windows-' + [Guid]::NewGuid().ToString('N')))
$payload = New-Item -ItemType Directory -Path (Join-Path $stage 'payload')

function Copy-Tree([string] $Source, [string] $Destination, [string[]] $Extra = @()) {
    & robocopy.exe $Source $Destination /E /MT:12 /R:0 /W:0 /NFL /NDL /NJH /NJS /NP @Extra
    if ($LASTEXITCODE -gt 7) { throw "Could not copy $Source." }
}

$node = New-Item -ItemType Directory -Path (Join-Path $payload 'node')
Copy-Item -LiteralPath (Join-Path $NodeRuntime 'node.exe'),(Join-Path $NodeRuntime 'LICENSE') -Destination $node
Copy-Tree $PythonRuntime (Join-Path $payload 'python') @('/XD','__pycache__')
foreach ($folder in @('api', 'scrapers')) {
    Copy-Tree (Join-Path $root "backend\$folder") (Join-Path $payload $folder) @('/XD','__pycache__')
}

$web = Join-Path $payload 'web'
Copy-Tree $frontend $web @('/XF','*.map')
Copy-Item -LiteralPath (Join-Path $root 'frontend\desktop-vinext.mjs') -Destination $web
foreach ($name in @('gateway.mjs', 'catalog.mjs', 'discover.mjs', 'discover-data.json', 'preferences.mjs', 'tmdb-request.mjs', 'artwork.mjs', 'streams.mjs', 'downloads.mjs', 'browse.mjs')) {
    Copy-Item -LiteralPath (Join-Path $root "desktop-server\$name") -Destination $web
}
Copy-Item -LiteralPath (Join-Path $root 'LICENSE') -Destination $payload

$managed = Join-Path $WebView2Sdk 'lib\net462'
$core = Join-Path $managed 'Microsoft.Web.WebView2.Core.dll'
$forms = Join-Path $managed 'Microsoft.Web.WebView2.WinForms.dll'
$loader = Join-Path $WebView2Sdk 'runtimes\win-x64\native\WebView2Loader.dll'
$desktop = New-Item -ItemType Directory -Path (Join-Path $payload 'desktop')
Copy-Item -LiteralPath $core,$forms,$loader,(Join-Path $WebView2Sdk 'LICENSE.txt'),(Join-Path $WebView2Sdk 'NOTICE.txt') -Destination $desktop

Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive = Join-Path $stage 'payload.zip'
[IO.Compression.ZipFile]::CreateFromDirectory($payload.FullName, $archive, [IO.Compression.CompressionLevel]::Optimal, $false)
$id = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.Substring(0, 16).ToLowerInvariant()
$buildInfo = Join-Path $stage 'BuildInfo.cs'
Set-Content -LiteralPath $buildInfo -Value ('internal static class BuildInfo { internal const string PayloadId = "' + $id + '"; }') -Encoding utf8

$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$exe = if ($OutputPath) { $OutputPath } else { Join-Path $build 'Download-Everything-From-Everywhere-windows-x64.exe' }
$icon = Join-Path $PSScriptRoot 'app.ico'
$launcher = Join-Path $PSScriptRoot 'Launcher.cs'
$window = Join-Path $PSScriptRoot 'DesktopWindow.cs'
& $compiler /nologo /target:winexe /platform:x64 /optimize+ "/out:$exe" "/win32icon:$icon" "/resource:$archive,desktop.payload.zip" /reference:System.IO.Compression.dll /reference:System.IO.Compression.FileSystem.dll "/reference:$core" "/reference:$forms" $launcher $window $buildInfo
if ($LASTEXITCODE -ne 0) { throw "Windows compiler exited with code $LASTEXITCODE." }
Get-Item -LiteralPath $exe
