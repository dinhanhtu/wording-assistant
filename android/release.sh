#!/usr/bin/env bash
# Builds the signed release APK with the key kept outside the repo.
# One-time key (the store and key share one password, kept in the .pass file); each line on its own, or joined with &&:
#   umask 077 && head -c 24 /dev/urandom | base64 | tr -d '=+/' > ~/.android/wording-release.pass && \
#   keytool -genkeypair -keystore ~/.android/wording-release.jks -alias wording -keyalg RSA -keysize 4096 \
#     -validity 36500 -dname "CN=Wording, O=ninosh.us" -storepass "$(cat ~/.android/wording-release.pass)" \
#     -keypass "$(cat ~/.android/wording-release.pass)"
# The Android SDK comes from sdk.nix: `nix-build sdk.nix -o .sdk` once.
set -euo pipefail
cd "$(dirname "$0")"
SDK=${WORDING_SDK:-$PWD/.sdk/libexec/android-sdk} # the Nix SDK; an inherited ANDROID_HOME may point at one that is not there
export ANDROID_HOME=$SDK
export WORDING_KEYSTORE=${WORDING_KEYSTORE:-$HOME/.android/wording-release.jks}
export WORDING_STORE_PASS=${WORDING_STORE_PASS:-$(cat "$HOME/.android/wording-release.pass")}
export WORDING_KEY_PASS=$WORDING_STORE_PASS
export WORDING_KEY_ALIAS=wording
./gradlew --no-daemon -Pandroid.aapt2FromMavenOverride="$SDK/build-tools/36.0.0/aapt2" testDebugUnitTest lintRelease assembleRelease
APK=app/build/outputs/apk/release/app-release.apk
"$SDK/build-tools/36.0.0/apksigner" verify --verbose --print-certs "$APK" | grep -E "Verifies|Verified using|certificate DN"
echo "$APK"
