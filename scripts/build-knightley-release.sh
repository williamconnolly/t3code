#!/usr/bin/env bash
set -euo pipefail

: "${RUNNER_TEMP:?}"
: "${KNIGHTLEY_VERSION:?}"
: "${KNIGHTLEY_CERTIFICATE:?Missing Developer ID certificate}"
: "${KNIGHTLEY_CERTIFICATE_PASSWORD:?Missing certificate password}"
: "${KNIGHTLEY_APPLE_ID:?Missing notarization Apple ID}"
: "${KNIGHTLEY_NOTARY_PASSWORD:?Missing notarization password}"
[[ $(uname -m) == arm64 && $KNIGHTLEY_VERSION =~ ^0\.2\.[1-9][0-9]*$ ]]

work=$(mktemp -d "$RUNNER_TEMP/knightley-sign.XXXXXXXX")
keychain="$work/signing.keychain-db"
mount="$work/mount"
output="$RUNNER_TEMP/knightley-release"
team=62Y4DH55J4
identity="Developer ID Application: William Connolly ($team)"
base="t3code-knightley-$KNIGHTLEY_VERSION-arm64"
mkdir -p "$mount" "$output"
cleanup() {
  hdiutil detach "$mount" >/dev/null 2>&1 || true
  security delete-keychain "$keychain" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

keychain_password=$(openssl rand -hex 32)
printf '%s' "$KNIGHTLEY_CERTIFICATE" | base64 -D > "$work/signing.p12"
security create-keychain -p "$keychain_password" "$keychain"
security set-keychain-settings -lut 7200 "$keychain"
security unlock-keychain -p "$keychain_password" "$keychain"
security import "$work/signing.p12" -k "$keychain" -P "$KNIGHTLEY_CERTIFICATE_PASSWORD" -T /usr/bin/codesign
security set-key-partition-list -S apple-tool:,apple: -s -k "$keychain_password" "$keychain" >/dev/null
security list-keychains -d user -s "$keychain"
rm "$work/signing.p12"
xcrun notarytool store-credentials knightley-ci --keychain "$keychain" \
  --apple-id "$KNIGHTLEY_APPLE_ID" --team-id "$team" --password "$KNIGHTLEY_NOTARY_PASSWORD"
unset KNIGHTLEY_CERTIFICATE KNIGHTLEY_CERTIFICATE_PASSWORD KNIGHTLEY_APPLE_ID KNIGHTLEY_NOTARY_PASSWORD keychain_password

export CSC_NAME="${identity#Developer ID Application: }"
export T3CODE_DESKTOP_KNIGHTLEY=true
export T3CODE_DESKTOP_UPDATE_FEED_URL=https://willc.sh/releases/t3code-knightley/updates/
vp run dist:desktop:artifact --platform mac --arch arm64 --target dmg \
  --build-version "$KNIGHTLEY_VERSION" --signed --output-dir "$work/build"

dmg="$output/$base.dmg"
cp "$work/build/$base.dmg" "$dmg"
codesign --force --timestamp --sign "$identity" --keychain "$keychain" "$dmg"
codesign --verify "$dmg"
if ! xcrun notarytool submit "$dmg" --keychain "$keychain" --keychain-profile knightley-ci \
  --wait --timeout 55m --output-format json > "$work/notary.json" ||
  ! jq -e '.status == "Accepted"' "$work/notary.json" >/dev/null; then
  cat "$work/notary.json"
  if submission=$(jq -er .id "$work/notary.json"); then
    xcrun notarytool log "$submission" --keychain "$keychain" --keychain-profile knightley-ci || true
  fi
  exit 1
fi
xcrun stapler staple "$dmg"
xcrun stapler validate "$dmg"
spctl --assess --type open --context context:primary-signature "$dmg"
hdiutil attach -nobrowse -readonly -mountpoint "$mount" "$dmg" >/dev/null
app="$work/T3 Code Knightley.app"
ditto "$mount/T3 Code Knightley.app" "$app"
codesign --verify --deep --strict "$app"
codesign --verify -R="identifier \"dev.willconnolly.t3code\" and certificate leaf[subject.OU] = \"$team\"" "$app"
plist="$app/Contents/Info.plist"
[[ $(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$plist") == "$KNIGHTLEY_VERSION" ]]
[[ $(/usr/libexec/PlistBuddy -c 'Print :CFBundleDisplayName' "$plist") == 'T3 Code (Knightley)' ]]
executable=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$plist")
[[ $(lipo -archs "$app/Contents/MacOS/$executable") == arm64 ]]
grep -Fx "url: $T3CODE_DESKTOP_UPDATE_FEED_URL" "$app/Contents/Resources/app-update.yml"
xcrun stapler staple "$app"
xcrun stapler validate "$app"
spctl --assess --type execute "$app"
ditto -c -k --keepParent "$app" "$output/$base.zip"
