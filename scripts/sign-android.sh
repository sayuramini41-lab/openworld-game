#!/bin/bash
# Signs every APK with the same key, so a new build installs over the old one (and the saves stay).
# SIGNING_KEY (repository secret) = <password>:<base64 of a PKCS12 keystore with the alias "openworld">
# The key is NOT kept in this public repository. Without the secret a temporary key is made, and that APK
# can only be installed after removing the previous one.
set -euo pipefail
GRADLE=android/app/build.gradle
DIR=${RUNNER_TEMP:-$(mktemp -d)}
KS="$DIR/openworld.p12"

if [ -n "${SIGNING_KEY:-}" ]; then
  KEY=$(printf '%s' "$SIGNING_KEY" | tr -d '[:space:]')
  PW=${KEY%%:*}
  printf '%s' "${KEY#*:}" | base64 -d > "$KS" || { echo "::error::SIGNING_KEY secret is not complete: paste the whole line"; exit 1; }
  echo "Signing with the fixed key"
else
  PW=temporary-key
  rm -f "$KS"
  keytool -genkeypair -keystore "$KS" -storetype PKCS12 -storepass "$PW" -alias openworld -keyalg RSA -keysize 2048 -validity 30 -dname "CN=temporary" >/dev/null 2>&1
  echo "::warning::No SIGNING_KEY secret: this APK has a temporary key and cannot update an installed one"
fi

# fail here, with a clear message, rather than deep inside the build
keytool -list -v -keystore "$KS" -storetype PKCS12 -storepass "$PW" -alias openworld > "$DIR/key.txt" 2>&1 \
  || { echo "::error::SIGNING_KEY secret does not open: paste the whole line again"; exit 1; }
FINGERPRINT=$(grep -m1 'SHA256:' "$DIR/key.txt" | sed 's/.*SHA256: *//')
echo "Key fingerprint (SHA-256): $FINGERPRINT"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  echo "APK key: $([ -n "${SIGNING_KEY:-}" ] && echo fixed || echo TEMPORARY) \`$FINGERPRINT\`" >> "$GITHUB_STEP_SUMMARY"
fi

# every build gets a higher version number than the one before
if [ -n "${GITHUB_RUN_NUMBER:-}" ]; then sed -i "s/versionCode [0-9]*/versionCode $GITHUB_RUN_NUMBER/" "$GRADLE"; fi

cat >> "$GRADLE" <<GRADLE

android {
    signingConfigs {
        debug {
            storeFile file('$KS')
            storeType 'PKCS12'
            storePassword '$PW'
            keyAlias 'openworld'
            keyPassword '$PW'
        }
    }
}
GRADLE
