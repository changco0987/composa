#!/bin/sh
# Homedroid "Alpine" runtime build: installs what Composa needs and builds the API and the web app.
set -eu
cd "$(dirname "$0")/../.."

apk add --no-cache dotnet10-sdk aspnetcore10-runtime icu-libs mariadb mariadb-client nginx nodejs npm rclone
command -v pnpm >/dev/null || npm install -g pnpm@12.29.0

# Cloudflare Tunnel client (not packaged for Alpine); only used when CLOUDFLARE_TUNNEL_TOKEN is set at start.
if ! command -v cloudflared >/dev/null; then
  case $(uname -m) in aarch64) arch=arm64 ;; x86_64) arch=amd64 ;; armv7l) arch=arm ;; *) arch=$(uname -m) ;; esac
  wget -qO /usr/local/bin/cloudflared "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-$arch" \
    && chmod +x /usr/local/bin/cloudflared || { rm -f /usr/local/bin/cloudflared; echo "warning: cloudflared download failed; the tunnel won't start" >&2; }
fi

# Android/proot can't reserve .NET's default GC address range; a hard heap limit avoids that.
export DOTNET_GCHeapHardLimit=0x40000000 DOTNET_CLI_TELEMETRY_OPTOUT=1

dotnet publish apps/api/src/Composa.Api/Composa.Api.csproj -c Release -o .out/api -p:OpenApiGenerateDocuments=false
pnpm install --frozen-lockfile --filter web...
pnpm --filter web build
