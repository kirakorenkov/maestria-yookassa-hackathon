#!/usr/bin/env bash
set -euo pipefail
umask 077

base=$1
node=$2
release=$3
llama_dir="$base/bin/llama-b7300"
model="$base/bin/Qwen3-1.7B-IQ4_XS.gguf"
if [[ ! -x "$llama_dir/llama-server" ]]; then
  mkdir -p "$llama_dir"
  archive="$base/bin/llama-b7300.tar.gz"
  curl -fsSL --retry 2 -o "$archive" https://github.com/ggml-org/llama.cpp/releases/download/b7300/llama-b7300-bin-ubuntu-x64.tar.gz
  printf '%s  %s\n' f4c4c9a7e69da3cedf9fc5ab7c261b1765a6dbc8b0a5f1913e7d08021cfe1887 "$archive" | sha256sum --check --status
  tar -xzf "$archive" --strip-components=1 -C "$llama_dir"
  rm "$archive"
fi
if [[ ! -f "$model" ]]; then
  curl -fsSL --retry 2 -o "$model.part" https://huggingface.co/bartowski/Qwen_Qwen3-1.7B-GGUF/resolve/dcb19155b962dbb6389f4691a982043a8e651022/Qwen_Qwen3-1.7B-IQ4_XS.gguf
  printf '%s  %s\n' 26bb1677b3dbd490e9b0e4e20b2356646f3a43819e795b39f772fdac07ba091d "$model.part" | sha256sum --check --status
  mv "$model.part" "$model"
fi

# На минимальном образе Ubuntu libgomp может отсутствовать. Распаковываем пакет Ubuntu рядом с моделью.
if ldd "$llama_dir/libggml-cpu-x64.so" | grep -q 'libgomp.so.1 => not found'; then
  (
    cd "$llama_dir"
    if [[ ! -e libgomp.so.1 ]]; then
      apt-get download libgomp1
      dpkg-deb -x libgomp1_*.deb openmp
      cp -L openmp/usr/lib/x86_64-linux-gnu/libgomp.so.1 .
      rm libgomp1_*.deb
    fi
  )
fi

old_pidfile="$base/local-model.pid"
if [[ -s "$old_pidfile" ]]; then
  old_pid=$(cat "$old_pidfile")
  if ps -p "$old_pid" -o args= | grep -F "$llama_dir/llama-server" | grep -Fq "$base/bin/Qwen3-0.6B-Q8_0.gguf"; then
    kill "$old_pid"
    for attempt in {1..5}; do
      kill -0 "$old_pid" 2>/dev/null || break
      sleep 1
    done
  fi
fi
if ! curl -fsS http://127.0.0.1:8090/health >/dev/null 2>&1; then
  awk '/MemAvailable:/ { exit ($2 < 1340000) }' /proc/meminfo || {
    printf 'На VPS недостаточно свободной памяти для проверки Qwen 1.7B.\n' >&2
    exit 1
  }
  LD_LIBRARY_PATH="$llama_dir" GGML_BACKEND_PATH="$llama_dir/libggml-cpu-x64.so" nohup "$llama_dir/llama-server" \
    --model "$model" --alias qwen3-1.7b --host 127.0.0.1 --port 8090 --ctx-size 4096 --parallel 1 --threads 1 --jinja \
    </dev/null >"$base/qwen-17b.log" 2>&1 &
  printf '%s\n' "$!" > "$base/qwen-17b.pid"
  if ! curl -fsS --retry 8 --retry-delay 2 --retry-all-errors http://127.0.0.1:8090/health >/dev/null; then
    ldd "$llama_dir/libggml-cpu-x64.so" >&2
    tail -n 35 "$base/qwen-17b.log" >&2
    exit 1
  fi
fi
cd "$release"
export MODEL_URL=http://127.0.0.1:8090 MODEL_NAME=qwen3-1.7b
"$node" check-model.mjs
ESTIMATE_CASE_FILTER='скриншот' ESTIMATE_REPORT="$base/local-model-estimate.json" "$node" check-estimate-scenarios.mjs