# chat Android WebView shell

Optional Android wrapper that loads the web chat in a full-screen WebView.

## Server address

The app asks for the server address on first launch. There is no server address
compiled into the APK.

- Start the web chat server first.
- Enter a URL such as https://chat.example.com/ or http://192.168.1.10:8090/
- The app stores the address locally and opens it.

If the server is unreachable, the error page has a "修改服务器地址" button.
To reconfigure an already working install, clear the app data or uninstall and
reinstall (the Android system stores the address in app preferences).

Use HTTPS for internet-facing servers. The manifest currently permits HTTP for
local deployments; remove usesCleartextTraffic for a production build.

## Requirements

- JDK 17
- Android SDK Platform 34
- Android SDK Build-Tools 34.0.0
- PowerShell 7+ (or Windows PowerShell 5.1)

## Build

    cd android
    $env:ANDROID_SDK_ROOT = "C:\Android\Sdk"
    $env:JAVA_HOME = "C:\Program Files\Java\jdk-17"
    $env:KEYSTORE_PASSWORD = "replace-with-a-strong-password"
    .\build.ps1

The script will:

1. run aapt2
2. compile Java
3. create classes.dex with d8
4. zipalign
5. create chat-release.keystore on first run
6. sign and verify chat.apk

Output: android/chat.apk

## App details

- Package: com.astrbot.chat
- App label: chat
- Version: 1.0.1
- Min SDK: 23 (Android 6.0)
- Target SDK: 34

## Features

- Full-screen WebView
- First-launch server setup, stored in app preferences
- Image picker for the web chat upload button
- Back button navigates WebView history first
- Offline error page with retry and server-address change
- Dark mode status bar sync via the AstrBotApp JavaScript bridge

## Signing

The first build creates chat-release.keystore with alias chat. Keep this
file and its password safe: future versions must be signed with the same key
to install as an update.

The GitHub release APK is signed with the maintainer's key. It is not included
in the source repository; only the signing certificate is embedded in the APK.

## Icon

Replace the PNG files under res/mipmap-* with your own launcher icon and
rebuild. The template icons are generic.
