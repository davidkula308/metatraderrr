#!/usr/bin/env bash
# Builds public/downloads/tradesim5.apk from this folder.
# Needs: JAVA_HOME (JDK 17) and ANDROID_SDK with build-tools;34.0.0 and platforms;android-34.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(dirname "$HERE")"
SDK="${ANDROID_SDK:?set ANDROID_SDK}"
BT="$SDK/build-tools/34.0.0"
JAR="$SDK/platforms/android-34/android.jar"
VERSION_CODE="$(grep -o 'VERSION_CODE = [0-9]*' "$HERE/src/app/tradesim/five/MainActivity.java" | grep -o '[0-9]*$')"
OUT="$(mktemp -d)"
# App name, colours and site address come from the web project, never hardcoded here.
APP_NAME="$(grep -o 'DEFAULT_APP_NAME = "[^"]*"' "$ROOT/src/lib/app/branding.server.ts" | sed 's/.*= "//;s/"$//')"
THEME="$(grep -o 'theme_color: "#[0-9a-fA-F]*"' "$ROOT/src/routes/api/public/manifest.ts" | grep -o '#[0-9a-fA-F]*')"
BG="$(grep -o 'background_color: "#[0-9a-fA-F]*"' "$ROOT/src/routes/api/public/manifest.ts" | grep -o '#[0-9a-fA-F]*')"
HOST="${APP_HOST:?set APP_HOST to the published site host}"
mkdir -p "$OUT/values" "$OUT/gen/app/tradesim/five"
printf '<resources><string name="app_name">%s</string></resources>\n' "$APP_NAME" > "$OUT/values/strings.xml"
printf 'package app.tradesim.five;\nfinal class BuildConfig { static final String HOST = "%s"; static final String THEME_COLOR = "%s"; static final String BACKGROUND_COLOR = "%s"; }\n' "$HOST" "$THEME" "$BG" > "$OUT/gen/app/tradesim/five/BuildConfig.java"

"$BT/aapt2" compile --dir "$HERE/res" -o "$OUT/res.zip"
"$BT/aapt2" compile "$OUT/values/strings.xml" -o "$OUT/strings.zip"
mkdir -p "$OUT/gen" "$OUT/classes" "$OUT/dex"
"$BT/aapt2" link -o "$OUT/base.apk" -I "$JAR" --manifest "$HERE/AndroidManifest.xml" \
  --min-sdk-version 24 --target-sdk-version 34 --version-code "$VERSION_CODE" --version-name "$VERSION_CODE.0" \
  --java "$OUT/gen" "$OUT/res.zip" "$OUT/strings.zip"
javac -source 1.8 -target 1.8 -bootclasspath "$JAR:$BT/core-lambda-stubs.jar" -nowarn -d "$OUT/classes" \
  $(find "$HERE/src" "$OUT/gen" -name '*.java')
"$BT/d8" --release --lib "$JAR" --min-api 24 --output "$OUT/dex" $(find "$OUT/classes" -name '*.class')
(cd "$OUT/dex" && zip -q -j "$OUT/base.apk" classes.dex)
"$BT/zipalign" -f -p 4 "$OUT/base.apk" "$OUT/aligned.apk"
"$BT/apksigner" sign --ks "$HERE/release.keystore" --ks-pass pass:tradesim5 --key-pass pass:tradesim5 \
  --out "$ROOT/public/downloads/tradesim5.apk" "$OUT/aligned.apk"
printf '{"versionCode":%s,"url":"/downloads/tradesim5.apk"}\n' "$VERSION_CODE" > "$ROOT/public/downloads/app.json"
rm -f "$ROOT/public/downloads/tradesim5.apk.idsig"
echo "Built public/downloads/tradesim5.apk (version $VERSION_CODE)"
