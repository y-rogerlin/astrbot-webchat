param(
    [string]$SdkRoot = $env:ANDROID_SDK_ROOT,
    [string]$JdkHome = $env:JAVA_HOME,
    [string]$KeystorePassword = $env:KEYSTORE_PASSWORD
)

# Native tools (javac/aapt2/d8) write warnings to stderr; keep going and rely on
# the explicit $LASTEXITCODE checks after every step instead.
$ErrorActionPreference = "Continue"

if (-not $SdkRoot) {
    throw "Set ANDROID_SDK_ROOT (or pass -SdkRoot) to an Android SDK with platform 34 and build-tools 34.0.0."
}
if (-not $JdkHome) {
    throw "Set JAVA_HOME (or pass -JdkHome) to a JDK 17 installation."
}

$root = $PSScriptRoot
$jdk = $JdkHome.TrimEnd('\')
$buildTools = Join-Path $SdkRoot "build-tools\34.0.0"
$androidJar = Join-Path $SdkRoot "platforms\android-34\android.jar"

foreach ($required in @(
    (Join-Path $jdk "bin\javac.exe"),
    (Join-Path $jdk "bin\jar.exe"),
    (Join-Path $jdk "bin\keytool.exe"),
    (Join-Path $buildTools "aapt2.exe"),
    (Join-Path $buildTools "d8.bat"),
    (Join-Path $buildTools "zipalign.exe"),
    (Join-Path $buildTools "apksigner.bat"),
    $androidJar
)) {
    if (-not (Test-Path $required)) {
        throw "Missing Android build dependency: $required"
    }
}

$env:JAVA_HOME = $jdk
$env:Path = "$jdk\bin;$buildTools;$env:Path"

$build = Join-Path $root "build"
if (Test-Path $build) { Remove-Item -Recurse -Force $build }
New-Item -ItemType Directory -Force (Join-Path $build "gen"), (Join-Path $build "classes"), (Join-Path $build "dex") | Out-Null

Write-Host "=== bundled web assets ==="
$webDist = Join-Path (Split-Path $root -Parent) "web\dist"
if (-not (Test-Path (Join-Path $webDist "index.html"))) {
    throw "web/dist not found. Run 'npm run build' in ../web first: the APK bundles the UI."
}
$assetsDir = Join-Path $build "assets"
New-Item -ItemType Directory -Force (Join-Path $assetsDir "www") | Out-Null
Copy-Item (Join-Path $webDist "*") (Join-Path $assetsDir "www") -Recurse -Force
$assetVersion = (Get-FileHash (Join-Path $webDist "index.html") -Algorithm SHA256).Hash.Substring(0, 12).ToLower()
Set-Content -Path (Join-Path $assetsDir "www\asset-version.txt") -Value $assetVersion -NoNewline -Encoding ASCII
Write-Host "bundled UI: $assetVersion"

Write-Host "=== aapt2 compile ==="
& (Join-Path $buildTools "aapt2.exe") compile --dir (Join-Path $root "res") -o (Join-Path $build "res.zip")
if ($LASTEXITCODE -ne 0) { throw "aapt2 compile failed" }

Write-Host "=== aapt2 link ==="
& (Join-Path $buildTools "aapt2.exe") link -o (Join-Path $build "app-unsigned.apk") -I $androidJar --manifest (Join-Path $root "AndroidManifest.xml") --java (Join-Path $build "gen") --min-sdk-version 23 --target-sdk-version 34 --version-code 5 --version-name "1.0.4" --custom-package com.astrbot.chat (Join-Path $build "res.zip") -A $assetsDir --auto-add-overlay
if ($LASTEXITCODE -ne 0) { throw "aapt2 link failed" }

Write-Host "=== javac ==="
& (Join-Path $jdk "bin\javac.exe") -encoding UTF-8 -source 8 -target 8 -Xlint:-options -classpath $androidJar -d (Join-Path $build "classes") (Join-Path $build "gen\com\astrbot\chat\R.java") (Join-Path $root "src\com\astrbot\chat\MainActivity.java")
if ($LASTEXITCODE -ne 0) { throw "javac failed" }

Write-Host "=== jar ==="
& (Join-Path $jdk "bin\jar.exe") cf (Join-Path $build "classes.jar") -C (Join-Path $build "classes") .
if ($LASTEXITCODE -ne 0) { throw "jar failed" }

Write-Host "=== d8 ==="
& (Join-Path $buildTools "d8.bat") --lib $androidJar --min-api 23 --output (Join-Path $build "dex") (Join-Path $build "classes.jar")
if ($LASTEXITCODE -ne 0) { throw "d8 failed" }

Write-Host "=== bundle dex ==="
& (Join-Path $jdk "bin\jar.exe") uf (Join-Path $build "app-unsigned.apk") -C (Join-Path $build "dex") classes.dex
if ($LASTEXITCODE -ne 0) { throw "adding classes.dex failed" }

Write-Host "=== zipalign ==="
& (Join-Path $buildTools "zipalign.exe") -f -p 4 (Join-Path $build "app-unsigned.apk") (Join-Path $build "app-aligned.apk")
if ($LASTEXITCODE -ne 0) { throw "zipalign failed" }

$keystore = Join-Path $root "chat-release.keystore"
if (-not (Test-Path $keystore)) {
    if (-not $KeystorePassword) {
        throw "Set KEYSTORE_PASSWORD (or pass -KeystorePassword) to create chat-release.keystore."
    }
    Write-Host "=== keytool (creating $keystore) ==="
    & (Join-Path $jdk "bin\keytool.exe") -genkeypair -v -keystore $keystore -storetype PKCS12 -alias chat -keyalg RSA -keysize 2048 -validity 10000 -storepass $KeystorePassword -keypass $KeystorePassword -dname "CN=chat, OU=AstrBot, O=AstrBot, C=CN"
    if ($LASTEXITCODE -ne 0) { throw "keytool failed" }
}

if (-not $KeystorePassword) {
    throw "Set KEYSTORE_PASSWORD (or pass -KeystorePassword) for the existing keystore."
}

Write-Host "=== apksigner ==="
& (Join-Path $buildTools "apksigner.bat") sign --ks $keystore --ks-key-alias chat --ks-pass "pass:$KeystorePassword" --key-pass "pass:$KeystorePassword" --out (Join-Path $root "chat.apk") (Join-Path $build "app-aligned.apk")
if ($LASTEXITCODE -ne 0) { throw "apksigner failed" }

Write-Host "=== verify ==="
& (Join-Path $buildTools "apksigner.bat") verify --verbose (Join-Path $root "chat.apk")
if ($LASTEXITCODE -ne 0) { throw "apksigner verify failed" }

Write-Host ""
Write-Host "Built: $(Join-Path $root 'chat.apk')"
