#!/usr/bin/env bash
# Run on the machine holding the original 0.1.0 preview key.
set -euo pipefail
if [ "$#" != 3 ]; then
  echo 'Usage: bash sign-preview.sh input-unsigned.apk keystore-file alias' >&2
  exit 2
fi
input=$1
store=$2
alias_name=$3
expected=58111b1d38b38d6f6d5d0c367df962db9cdaae5afa97c7aaedd8f5dd02ff39c6
if [ -n "${ANDROID_HOME:-}" ]; then
  export PATH="$ANDROID_HOME/build-tools/36.0.0:$PATH"
fi
manifest=$(aapt dump badging "$input")
if ! grep -q "^package: name='dz.benouatas.sbi.preview' versionCode='4' versionName='0.1.3-preview'" <<<"$manifest"; then
  echo 'Expected the SBI 0.1.3 preview package with version code 4.' >&2
  exit 1
fi
output=SBI-Android-0.1.3-preview.apk
if [ -e "$output" ]; then echo "Already exists: $output" >&2; exit 1; fi
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
zipalign -f -P 16 4 "$input" "$tmp/aligned.apk"
apksigner sign --ks "$store" --ks-key-alias "$alias_name" --v4-signing-enabled false --out "$tmp/signed.apk" "$tmp/aligned.apk"
cert=$(apksigner verify --print-certs "$tmp/signed.apk")
if ! grep -Fxq "Signer #1 certificate SHA-256 digest: $expected" <<<"$cert"; then
  echo "Wrong certificate. Use the original SBI Android Preview private key." >&2
  exit 1
fi
zipalign -c -P 16 4 "$tmp/signed.apk"
cp "$tmp/signed.apk" "$output"
echo "Verified $output"
