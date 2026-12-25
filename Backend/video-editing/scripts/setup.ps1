# Installs everything the app needs INSIDE this folder: Node packages, FFmpeg, a private Python, and the AI models.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root
function Assert-Ok($what) { if ($LASTEXITCODE -ne 0) { throw "$what failed (exit $LASTEXITCODE)" } }

Write-Output '1/4 Node packages (includes FFmpeg and FFprobe)'
npm install; Assert-Ok 'npm install'

Write-Output '2/4 Private Python'
$env:UV_PYTHON_INSTALL_DIR = "$root\tools\python"
$env:UV_CACHE_DIR = "$root\.cache\uv"
$env:UV_PYTHON_INSTALL_REGISTRY = '0'
$env:UV_PYTHON_INSTALL_BIN = '0'
$uv = "$root\tools\uv\uv.exe"
if (-not (Test-Path $uv)) {
  New-Item -ItemType Directory -Force "$root\tools\uv" | Out-Null
  Invoke-WebRequest 'https://github.com/astral-sh/uv/releases/latest/download/uv-x86_64-pc-windows-msvc.zip' -OutFile "$root\tools\uv\uv.zip"
  Expand-Archive "$root\tools\uv\uv.zip" "$root\tools\uv" -Force
  Remove-Item "$root\tools\uv\uv.zip"
}
if (-not (Test-Path "$root\tools\venv\Scripts\python.exe")) { & $uv venv --python 3.12 "$root\tools\venv"; Assert-Ok 'python venv' }
& $uv pip install --python "$root\tools\venv\Scripts\python.exe" -r "$root\python\requirements.txt"; Assert-Ok 'python packages'

Write-Output '3/4 AI models (speech-to-text, background removal)'
New-Item -ItemType Directory -Force "$root\models" | Out-Null
if (-not (Test-Path "$root\models\u2netp.onnx")) {
  Invoke-WebRequest 'https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx' -OutFile "$root\models\u2netp.onnx"
}
& "$root\tools\venv\Scripts\python.exe" "$root\python\fetch_whisper.py" "$root\models"; Assert-Ok 'whisper model'

Write-Output '4/4 Environment file'
if (-not (Test-Path "$root\.env")) { Copy-Item "$root\.env.example" "$root\.env"; Write-Output 'Created .env' }
Write-Output 'Setup complete.'
