#!/bin/sh
# Homedroid "Alpine" runtime build: installs what Composa needs and builds the API and the web app.
set -eu
cd "$(dirname "$0")/../.."

apk add --no-cache dotnet10-sdk aspnetcore10-runtime icu-libs mariadb mariadb-client nginx nodejs npm
command -v pnpm >/dev/null || npm install -g pnpm@12.29.0

# Android/proot can't reserve .NET's default GC address range; a hard heap limit avoids that.
export DOTNET_GCHeapHardLimit=0x40000000 DOTNET_CLI_TELEMETRY_OPTOUT=1

dotnet publish apps/api/src/Composa.Api/Composa.Api.csproj -c Release -o .out/api -p:OpenApiGenerateDocuments=false
pnpm install --frozen-lockfile --filter web...
pnpm --filter web build
