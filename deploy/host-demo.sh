#!/usr/bin/env bash
set -euo pipefail
umask 077

base=$1
release="$base/releases/$2"
mkdir -p "$release" "$base/bin"
chmod 600 "$base/model.env" "$base/payment.env"
tar -xzf "$base/demo.tar.gz" -C "$release"
rm "$base/demo.tar.gz"

node_version=v24.18.0
node_dist="node-$node_version-linux-x64"
node="$base/bin/$node_dist/bin/node"
if [[ ! -x "$node" ]]; then
  (
    cd "$base/bin"
    curl -fsSLO "https://nodejs.org/dist/$node_version/$node_dist.tar.xz"
    curl -fsSL "https://nodejs.org/dist/$node_version/SHASUMS256.txt" |
      awk -v file="$node_dist.tar.xz" '$2 == file' | sha256sum --check --status
    tar -xf "$node_dist.tar.xz"
    rm "$node_dist.tar.xz"
  )
fi

cloudflared="$base/bin/cloudflared"
if [[ ! -x "$cloudflared" ]]; then
  curl -fsSL https://github.com/cloudflare/cloudflared/releases/download/2026.12.0/cloudflared-linux-amd64 -o "$cloudflared"
  chmod 700 "$cloudflared"
fi

running() {
  [[ -s "$1" ]] && ps -p "$(cat "$1")" -o args= | grep -Fq -- "$2"
}

if ! running "$base/tunnel.pid" "$cloudflared"; then
  nohup "$cloudflared" tunnel --no-autoupdate --protocol http2 --url http://127.0.0.1:8787 </dev/null >"$base/tunnel.log" 2>&1 &
  printf '%s\n' "$!" > "$base/tunnel.pid"
fi

url=
for attempt in {1..20}; do
  url=$(grep -m1 -Eo 'https://[a-z0-9-]+\.trycloudflare\.com' "$base/tunnel.log" || true)
  [[ -n "$url" ]] && break
  sleep 2
done
if [[ -z "$url" ]]; then
  tail -n 25 "$base/tunnel.log" >&2
  exit 1
fi

model_env="$base/model.env"
if [[ "${3:-false}" == true ]]; then
  if timeout 160 bash "$release/deploy/check-local-model.sh" "$base" "$node" "$release" >&2; then
    printf 'MODEL_URL=http://127.0.0.1:8090\nMODEL_NAME=qwen3-1.7b\n' > "$base/local-model.env"
    printf 'Проверка Qwen на Timeweb пройдена.\n' >&2
  else
    printf 'Малая Qwen не прошла проверку. Сохраняем подключение Qwen 4B.\n' >&2
    rm -f "$base/local-model.env"
  fi
fi
if [[ -f "$base/local-model.env" ]] && curl -fsS --max-time 2 http://127.0.0.1:8090/health >/dev/null; then
  model_env="$base/local-model.env"
fi

if running "$base/demo.pid" "$base/releases/"; then
  kill "$(cat "$base/demo.pid")"
  for attempt in {1..10}; do
    running "$base/demo.pid" "$base/releases/" || break
    sleep 1
  done
fi
DEMO_ORIGIN="$url" MAESTRIA_PUBLIC_PREVIEW=1 HOST=127.0.0.1 PORT=8787 \
  nohup "$node" --env-file="$model_env" --env-file="$base/payment.env" "$release/server.mjs" </dev/null >"$base/demo.log" 2>&1 &
printf '%s\n' "$!" > "$base/demo.pid"

if ! curl -fsS --retry 4 --retry-connrefused http://127.0.0.1:8787/api/order >/dev/null; then
  tail -n 25 "$base/demo.log" >&2
  exit 1
fi
# Публичный вход на своём домене переживает смену адреса туннеля при новой выкладке.
site=$(dirname "$base")
site_release=$(readlink -f "$site/current")
if [[ "$site_release" != "$site/releases"/disabled-* ]]; then
  printf 'Для ссылки демо ожидался выключенный релиз прежнего сайта.\n' >&2
  exit 1
fi
mkdir -p "$site_release/demo"
entry=$(mktemp "$site_release/demo/.index.XXXXXX")
cat > "$entry" <<EOF
<!doctype html>
<html lang="ru">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="0;url=$url/">
<title>Конкурсное демо Maestria</title>
<h1>Конкурсное демо Maestria</h1>
<p><a href="$url/">Открыть демо</a></p>
</html>
EOF
chmod 755 "$site_release/demo"
chmod 644 "$entry"
mv -f "$entry" "$site_release/demo/index.html"
printf '%s\n' "$url"