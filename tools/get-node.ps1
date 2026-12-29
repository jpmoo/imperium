# Puts a private copy of Node.js in .node\win for start-windows.bat. Changes nothing else.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'      # the progress bar makes downloads many times slower
$version = '22.24.0'
# checksums published at nodejs.org/dist/v<version>/SHASUMS256.txt
$sums = @{
  'x64'   = '4263b6f719b291ceec663d4416100e745429f3981e76eb97d362409e635e3366'
  'arm64' = '05f458a6f16a9f035b1ee8e007416892b081fc3e3ce89f8f60feba99a8efae61'
}
$cpu = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
$arch = switch ($cpu) { 'AMD64' { 'x64' } 'ARM64' { 'arm64' } default { $null } }
if (-not $arch) { Write-Host '  This needs a 64-bit version of Windows.'; exit 1 }

$name = "node-v$version-win-$arch"
$zip = Join-Path ([IO.Path]::GetTempPath()) ("imperium-" + [Guid]::NewGuid().ToString('N') + '.zip')
$dir = Join-Path (Split-Path -Parent $PSScriptRoot) '.node\win'
$archive = $null
try {
  Write-Host '  Downloading Node.js. This can take a minute or two...'
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  Invoke-WebRequest -UseBasicParsing -Uri "https://nodejs.org/dist/v$version/$name.zip" -OutFile $zip

  $sha = [Security.Cryptography.SHA256]::Create()
  $file = [IO.File]::OpenRead($zip)
  try { $got = [BitConverter]::ToString($sha.ComputeHash($file)).Replace('-', '').ToLower() } finally { $file.Dispose() }
  if ($got -ne $sums[$arch]) { throw 'The download is damaged or not the real one, so it was thrown away. Start again to retry.' }

  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [void](New-Item -ItemType Directory -Force -Path $dir)
  $archive = [IO.Compression.ZipFile]::OpenRead($zip)
  $entry = $archive.GetEntry("$name/node.exe")
  if (-not $entry) { throw 'The download does not hold node.exe.' }
  [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, (Join-Path $dir 'node.exe'), $true)
  Write-Host '  Node.js is ready.'
} catch {
  Write-Host "  $($_.Exception.Message)"
  exit 1
} finally {
  if ($archive) { $archive.Dispose() }
  Remove-Item -Force -ErrorAction SilentlyContinue -LiteralPath $zip
}
