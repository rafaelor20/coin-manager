#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FRONTEND_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
IMAGE_NAME="coin-manager-android-builder"

detect_lan_ip() {
  local ip
  ip="$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for (i=1;i<=NF;i++) if ($i=="src") {print $(i+1); exit}}')"
  if [[ -z "${ip}" ]]; then
    ip="$(hostname -I 2>/dev/null | awk '{print $1}')"
  fi
  echo "${ip}"
}

if [[ -z "${REACT_APP_API_BASE_URL:-}" ]]; then
  LAN_IP="$(detect_lan_ip)"
  if [[ -z "${LAN_IP}" ]]; then
    echo "Erro: nao foi possivel detectar o IP local. Defina REACT_APP_API_BASE_URL=http://<SEU_IP>:8080/api" >&2
    exit 1
  fi
  export REACT_APP_API_BASE_URL="http://${LAN_IP}:8080/api"
fi

echo "==> Building React bundle with REACT_APP_API_BASE_URL=${REACT_APP_API_BASE_URL}"
cd "${FRONTEND_DIR}"
npm run build

echo "==> Syncing web assets to Capacitor Android project"
CAPACITOR_TELEMETRY=false npx cap sync android

if [[ -n "${ANDROID_HOME:-}" && -d "${ANDROID_HOME}" ]]; then
  echo "==> Compiling debug APK with local Android SDK (${ANDROID_HOME})"
  cd "${FRONTEND_DIR}/android"
  ./gradlew assembleDebug
else
  echo "==> Building Android SDK Docker image (${IMAGE_NAME})"
  docker build -f "${FRONTEND_DIR}/Dockerfile.android" -t "${IMAGE_NAME}" "${FRONTEND_DIR}"

  GRADLE_CACHE_DIR="${HOME}/.cache/coin-manager-gradle"
  ANDROID_HOME_CACHE_DIR="${HOME}/.cache/coin-manager-android-home"
  mkdir -p "${GRADLE_CACHE_DIR}" "${ANDROID_HOME_CACHE_DIR}"

  echo "==> Compiling debug APK inside Docker"
  docker run --rm \
    -u "$(id -u):$(id -g)" \
    -e HOME=/tmp/android-home \
    -e ANDROID_USER_HOME=/tmp/android-home/.android \
    -e GRADLE_USER_HOME=/tmp/gradle-home \
    -v "${FRONTEND_DIR}:/workspace/front-end" \
    -v "${GRADLE_CACHE_DIR}:/tmp/gradle-home" \
    -v "${ANDROID_HOME_CACHE_DIR}:/tmp/android-home" \
    -w /workspace/front-end/android \
    "${IMAGE_NAME}" \
    ./gradlew assembleDebug --no-daemon -Duser.home=/tmp/android-home
fi

APK_PATH="${FRONTEND_DIR}/android/app/build/outputs/apk/debug/coin-manager-debug.apk"
echo "==> APK generated at: ${APK_PATH}"
ls -lh "${APK_PATH}"
