#!/usr/bin/env bash
set -euo pipefail
umask 077

base=$1
node=$2
release=$3
llama_dir="$base/bin/llama-b7300"
model="$base/bin/Qwen3-0.6B-Q8_0.gguf"
if [[ ! -x "$llama_dir/llama-server" ]]; then
  mkdir -p "$llama_dir"
  archive="$base/bin/llama-b7300.tar.gz"
  curl -fsSL --retry 2 -o "$archive" https://github.com/ggml-org/llama.cpp/releases/download/b7300/llama-b7300-bin-ubuntu-x64.tar.gz
  printf '%s  %s\n' f4c4c9a7e69da3cedf9fc5ab7c261b1765a6dbc8b0a5f1913e7d08021cfe1887 "$archive" | sha256sum --check --status
  tar -xzf "$archive" --strip-components=1 -C "$llama_dir"
  rm "$archive"
fi
if [[ ! -f "$model" ]]; then
  curl -fsSL --retry 2 -o "$model.part" https://huggingface.co/Qwen/Qwen3-0.6B-GGUF/resolve/23749fefcc72300e3a2ad315e1317431b06b590a/Qwen3-0.6B-Q8_0.gguf
  printf '%s  %s\n' 9465e63a22add5354d9bb4b99e90117043c7124007664907259bd16d043bb031 "$model.part" | sha256sum --check --status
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

if ! curl -fsS http://127.0.0.1:8089/health >/dev/null 2>&1; then
  LD_LIBRARY_PATH="$llama_dir" GGML_BACKEND_PATH="$llama_dir/libggml-cpu-x64.so" nohup "$llama_dir/llama-server" \
    --model "$model" --alias qwen3-0.6b --host 127.0.0.1 --port 8089 --ctx-size 4096 --parallel 1 --threads 1 --jinja \
    </dev/null >"$base/local-model.log" 2>&1 &
  printf '%s\n' "$!" > "$base/local-model.pid"
  if ! curl -fsS --retry 8 --retry-delay 2 --retry-all-errors http://127.0.0.1:8089/health >/dev/null; then
    ldd "$llama_dir/libggml-cpu-x64.so" >&2
    tail -n 35 "$base/local-model.log" >&2
    exit 1
  fi
fi
cd "$release"
export MODEL_URL=http://127.0.0.1:8089 MODEL_NAME=qwen3-0.6b
"$node" check-model.mjs
ESTIMATE_CASE_FILTER='скриншот' ESTIMATE_REPORT="$base/local-model-estimate.json" "$node" check-estimate-scenarios.mjs