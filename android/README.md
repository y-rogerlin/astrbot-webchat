# chat Android WebView shell

Optional Android wrapper that loads the web chat in a full-screen WebView.

## Configure the server address

Edit:

    android/res/values/strings.xml

Set:

    <string name="server_url">https://chat.example.com/</string>

Use HTTPS if possible. The manifest currently permits cleartext HTTP so the
default local deployment works; remove that if you only use HTTPS.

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
- Version: 1.0.0
- Min SDK: 23 (Android 6.0)
- Target SDK: 34

## Features

- Full-screen WebView
- Image picker for the web chat upload button
- Back button navigates WebView history first
- Offline error page with retry
- Dark mode status bar sync via the AstrBotApp JavaScript bridge

## Signing

The first build creates chat-release.keystore with alias chat. Keep this
file and its password safe: future versions must be signed with the same key
to install as an update.

## Icon

Replace the PNG files under res/mipmap-* with your own launcher icon and
rebuild. The template icons are generic.
