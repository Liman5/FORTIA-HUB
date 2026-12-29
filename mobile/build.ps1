param([ValidateSet('sync','open','debug','test','release','bundle','install')][string]$Task='test')
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
if (!(Test-Path node_modules/.bin/cap.cmd)) { npm.cmd ci; if($LASTEXITCODE){exit $LASTEXITCODE} }
if (!$env:ANDROID_HOME -and (Test-Path C:\dev\android-sdk)) { $env:ANDROID_HOME='C:\dev\android-sdk' }
if (!$env:JAVA_HOME -and (Test-Path "$env:TEMP/fortia-jdk21/bin/java.exe")) { $env:JAVA_HOME="$env:TEMP/fortia-jdk21" }
if ($Task -in 'release','bundle') {
 foreach($key in 'FORTIA_KEYSTORE','FORTIA_STORE_PASSWORD','FORTIA_KEY_ALIAS','FORTIA_KEY_PASSWORD') {
  if(![Environment]::GetEnvironmentVariable($key)){throw "Variable de signature absente : $key"}
 }
 if(!(Test-Path -LiteralPath $env:FORTIA_KEYSTORE -PathType Leaf)){throw 'Clé de signature introuvable.'}
}
# Capacitor writes an ignored native assets config. Never modify the shared
# source config, even when native Firebase is available on this workstation.
& ./node_modules/.bin/cap.cmd sync android
if($LASTEXITCODE){exit $LASTEXITCODE}
$nativeCfg=Join-Path $PSScriptRoot 'android/app/src/main/assets/capacitor.config.json'
$cfg=Get-Content -LiteralPath $nativeCfg -Raw | ConvertFrom-Json
$firebaseConfig = 'android/app/google-services.json'
$gradle = Get-Content -LiteralPath 'android/app/build.gradle' -Raw
$version = [regex]::Match($gradle, '(?m)^\s*versionCode\s+([1-9][0-9]*)\s*$')
if (!$version.Success) { throw 'versionCode Android introuvable.' }
$cfg.appendUserAgent = ' FortiaAndroid/1 FortiaBuild/' + $version.Groups[1].Value
if (Test-Path -LiteralPath $firebaseConfig) {
  $firebase = Get-Content -LiteralPath $firebaseConfig -Raw | ConvertFrom-Json
  if ($firebase.project_info.project_id -ne 'fortia-hub' -or -not ($firebase.client | Where-Object { $_.client_info.android_client_info.package_name -eq 'com.fortiahub.app' })) {
    throw 'Configuration Firebase incorrecte : projet fortia-hub et package com.fortiahub.app requis.'
  }
  $cfg.appendUserAgent += ' FCMReady'
}
[IO.File]::WriteAllText($nativeCfg,($cfg|ConvertTo-Json -Depth 10),[Text.UTF8Encoding]::new($false))
if ($Task -eq 'sync'){exit 0}
if ($Task -eq 'open'){ & ./node_modules/.bin/cap.cmd open android; exit $LASTEXITCODE }
Set-Location android
$targets=@{debug='assembleDebug';test='assembleDebug';install='installDebug';release='assembleRelease';bundle='bundleRelease'}
& ./gradlew.bat --max-workers=2 :app:testDebugUnitTest (":app:"+$targets[$Task])
exit $LASTEXITCODE
