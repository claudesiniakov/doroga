#!/usr/bin/env bash
set -euo pipefail
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

repository=${DOROGA_REPOSITORY:-/root/doroga-bare.git}
document_root=${DOROGA_DOCUMENT_ROOT:-/var/www/doroga}
state=${STATE_DIRECTORY:-/var/lib/doroga-deploy}
stack_dir=${DOROGA_STACK_DIR:-/opt/doroga-stack}
env_file=${DOROGA_ENV_FILE:-/etc/doroga/deploy.env}
nginx_site=${DOROGA_NGINX_SITE:-/etc/nginx/sites-available/doroga}
self_bin=/usr/local/libexec/doroga-publish
preview_url=${DOROGA_PREVIEW_URL:-https://127.0.0.1:8093/leaderboard}
log_file="$state/last.log"

mkdir -p "$state"
exec 9>"$state/deploy.lock"
flock -w 120 9

revision=$(git --git-dir="$repository" rev-parse --verify 'refs/heads/main^{commit}')
if [[ -f "$state/revision" && $(cat "$state/revision") == "$revision" && "${DOROGA_FORCE:-0}" != "1" ]]; then
  exit 0
fi

build=$(mktemp -d "$state/build.XXXXXXXX")
trap 'rm -rf -- "$build"' EXIT
git --git-dir="$repository" archive "$revision" | tar -xf - -C "$build"

# 1. Самообновление publish.sh из репозитория (ДО запуска tee, чтобы tee не наследовал fd 9 / flock)
if [[ "${DOROGA_REEXEC:-0}" != "1" && -f "$build/deploy/publish.sh" && -f "$self_bin" ]]; then
  sed -i 's/\r$//' "$build/deploy/publish.sh"
  if ! cmp -s "$build/deploy/publish.sh" "$self_bin"; then
    install -m 755 "$build/deploy/publish.sh" "$self_bin.tmp"
    mv -f "$self_bin.tmp" "$self_bin"
    printf 'doroga-publish self-updated from %s, re-executing...\n' "${revision:0:7}"
    rm -rf -- "$build"
    trap - EXIT
    flock -u 9 || true
    exec 9>&-
    exec env DOROGA_REEXEC=1 "$self_bin" "$@"
  fi
fi

# Дублируем лог последнего деплоя в читаемый файл (секреты не печатаются; закрываем fd 9 внутри tee)
: > "$log_file"
chmod 644 "$log_file"
exec > >(exec 9>&-; exec tee -a "$log_file") 2>&1
printf '[%s] Starting deploy of %s\n' "$(date -u +%H:%M:%SZ)" "$revision"

# 1b. Самообновление systemd unit (если изменился)
if [[ -f "$build/deploy/systemd/doroga-deploy.service" ]]; then
  if ! cmp -s "$build/deploy/systemd/doroga-deploy.service" /etc/systemd/system/doroga-deploy.service; then
    install -m 644 "$build/deploy/systemd/doroga-deploy.service" /etc/systemd/system/doroga-deploy.service
    systemctl daemon-reload
    printf 'doroga-deploy.service updated\n'
  fi
fi

# 2. Сборка и публикация фронта
cd "$build"
printf '%s\n' "$revision" > revision.txt
npm ci --no-audit --no-fund
npm run build
test -s dist/index.html
test -s dist/leaderboard.html

# Сначала публикуем ассеты, чтобы все версии HTML могли загрузить свои файлы.
mkdir -p "$document_root/assets"
rsync -a --chmod=D755,F644 dist/assets/ "$document_root/assets/"
rsync -a --chmod=D755,F644 --exclude='/assets/' dist/ "$document_root/"

# 3. Автообновление Nginx (с автоматическим откатом при ошибке)
if [[ -f "$build/deploy/nginx.conf" ]]; then
  if [[ ! -f "$nginx_site" ]] || ! cmp -s "$build/deploy/nginx.conf" "$nginx_site"; then
    nginx_bak=$(mktemp)
    if [[ -f "$nginx_site" ]]; then
      cp -a -- "$nginx_site" "$nginx_bak"
    fi
    install -m 644 "$build/deploy/nginx.conf" "$nginx_site"
    if /usr/sbin/nginx -t && systemctl reload nginx; then
      rm -f -- "$nginx_bak"
      printf 'Nginx config updated and reloaded\n'
    else
      if [[ -s "$nginx_bak" ]]; then
        cp -a -- "$nginx_bak" "$nginx_site"
      fi
      rm -f -- "$nginx_bak"
      printf 'Nginx config test failed, rolled back\n' >&2
      exit 1
    fi
  fi
fi

# 4. Деплой PostgreSQL + Java API + Orchid Admin через Docker Compose (постоянный проект /opt/doroga-stack)
if [[ -d "$build/backend-java" && -d "$build/admin-orchid" && -f "$build/deploy/docker-compose.yml" ]]; then
  if [[ ! -f "$env_file" ]]; then
    printf 'Missing %s — run bootstrap-server.sh first\n' "$env_file" >&2
    exit 1
  fi

  mkdir -p "$stack_dir/deploy"
  rsync -a --delete "$build/backend-java/" "$stack_dir/backend-java/"
  rsync -a --delete "$build/admin-orchid/" "$stack_dir/admin-orchid/"
  install -m 644 "$build/deploy/docker-compose.yml" "$stack_dir/deploy/docker-compose.yml"

  # Освобождаем порт 8094 от legacy Node-сервера рекордов (SQLite сохраняется как бэкап)
  if systemctl is-active --quiet doroga-records.service 2>/dev/null || systemctl is-enabled --quiet doroga-records.service 2>/dev/null; then
    systemctl disable --now doroga-records.service || true
    printf 'Disabled legacy doroga-records.service\n'
  fi

  dc() {
    docker compose -p doroga --env-file "$env_file" -f "$stack_dir/deploy/docker-compose.yml" "$@"
  }

  hash_tree() {
    (cd "$stack_dir" && find "$@" -type f | LC_ALL=C sort | xargs sha256sum) | sha256sum | awk '{print $1}'
  }

  java_hash=$(hash_tree backend-java deploy/docker-compose.yml)
  admin_hash=$(hash_tree admin-orchid deploy/docker-compose.yml)
  running_svcs=$(dc ps --status running --services 2>/dev/null || true)

  need_pg=0
  need_java=0
  need_admin=0
  grep -qx 'postgres' <<<"$running_svcs" || need_pg=1
  if [[ ! -f "$state/java.hash" || $(cat "$state/java.hash") != "$java_hash" ]] || ! grep -qx 'doroga-api' <<<"$running_svcs"; then
    need_java=1
  fi
  if [[ ! -f "$state/admin.hash" || $(cat "$state/admin.hash") != "$admin_hash" ]] || ! grep -qx 'doroga-admin' <<<"$running_svcs"; then
    need_admin=1
  fi

  if [[ "$need_pg" == "1" ]]; then
    dc up -d postgres
  fi

  if [[ "$need_java" == "1" ]]; then
    printf 'Building & starting doroga-api (Java 17)...\n'
    dc up -d --build postgres doroga-api
    printf '%s\n' "$java_hash" > "$state/java.hash.tmp"
    mv -f "$state/java.hash.tmp" "$state/java.hash"
    # Промежуточная очистка build-кэша для экономии места на диске
    docker image prune -f >/dev/null 2>&1 || true
    docker builder prune -f --keep-storage=250MB >/dev/null 2>&1 || true
  fi

  if [[ "$need_admin" == "1" ]]; then
    printf 'Building & starting doroga-admin (dskripchenko/laravel-admin)...\n'
    dc up -d --build doroga-admin
    printf '%s\n' "$admin_hash" > "$state/admin.hash.tmp"
    mv -f "$state/admin.hash.tmp" "$state/admin.hash"
    docker image prune -f >/dev/null 2>&1 || true
    docker builder prune -f --keep-storage=250MB >/dev/null 2>&1 || true
  fi

  # 5. Health-checks бэкенда и админки
  curl --noproxy '*' --fail --silent --show-error --retry 30 --retry-all-errors --retry-delay 2 --max-time 5 \
    http://127.0.0.1:8094/actuator/health >/dev/null
  curl --noproxy '*' --insecure --fail --silent --show-error --retry 5 --retry-all-errors --retry-delay 1 --max-time 10 \
    https://127.0.0.1:8093/api/config >/dev/null
  curl --noproxy '*' --insecure --fail --silent --show-error --retry 5 --retry-all-errors --retry-delay 1 --max-time 10 \
    https://127.0.0.1:8093/api/leaderboard >/dev/null

  # 5a. Проверка полного цикла сохранения заезда: start -> finish -> submit -> повторный submit (+ очистка)
  rec_cj=$(mktemp)
  rec_body=$(mktemp)
  rec_fail=0
  rec_host='https://72.56.126.248:8093'
  rec_curl() {
    curl --noproxy '*' --insecure --silent --resolve 72.56.126.248:8093:127.0.0.1 -c "$rec_cj" -b "$rec_cj" -H 'Content-Type: application/json' "$@"
  }
  rec_code=$(rec_curl -o "$rec_body" -w '%{http_code}' -X POST -d '{"action":"start"}' "${rec_host}/api/records?metric=time" || echo '000')
  rec_tok=$(node -e "try{const d=JSON.parse(require('fs').readFileSync(0,'utf8'));process.stdout.write(d.run||'')}catch{}" < "$rec_body" 2>/dev/null || true)
  printf 'Records smoke start -> HTTP %s\n' "$rec_code"
  if [[ "$rec_code" != "201" || -z "$rec_tok" ]]; then
    rec_fail=1
  else
    rec_tel='{"endReason":"arrest","crashesTotal":1,"atFaultCrashes":1,"avgSpeedKmh":60.5,"coinsCollected":5,"kbmStartClass":"3","kbmEndClass":"1","yearsCompleted":0,"years":[{"yearNo":1,"hadOsago":true,"hadKasko":false,"kaskoAggregateLimit":false,"kaskoLimitCoins":0,"osagoPrice":10,"kaskoPrice":0,"crashes":1,"atFaultCrashes":1,"kbmClassStart":"3","kbmClassEnd":"1","avgSpeedKmh":60.5,"coinsCollected":5}]}'
    fin_code=$(rec_curl -o "$rec_body" -w '%{http_code}' -X POST -d "{\"action\":\"finish\",\"run\":\"${rec_tok}\",\"durationMs\":3000,\"telemetry\":${rec_tel}}" "${rec_host}/api/records?metric=time" || echo '000')
    printf 'Records smoke finish -> HTTP %s\n' "$fin_code"
    [[ "$fin_code" == "200" ]] || rec_fail=1
    sub_code=$(rec_curl -o "$rec_body" -w '%{http_code}' -X POST -d "{\"action\":\"submit\",\"run\":\"${rec_tok}\",\"email\":\"smoke-check@example.invalid\",\"telemetry\":${rec_tel}}" "${rec_host}/api/records?metric=time" || echo '000')
    printf 'Records smoke submit -> HTTP %s\n' "$sub_code"
    if [[ "$sub_code" != "201" ]] || ! grep -q '"delayed":true' "$rec_body"; then
      printf '  body: %s\n' "$(head -c 240 "$rec_body")" >&2
      rec_fail=1
    fi
    sub2_code=$(rec_curl -o "$rec_body" -w '%{http_code}' -X POST -d "{\"action\":\"submit\",\"run\":\"${rec_tok}\",\"email\":\"smoke-check@example.invalid\",\"telemetry\":${rec_tel}}" "${rec_host}/api/records?metric=time" || echo '000')
    printf 'Records smoke re-submit -> HTTP %s\n' "$sub2_code"
    [[ "$sub2_code" == "201" ]] || rec_fail=1
    dc exec -T -e REC_TOK="$rec_tok" postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -c "DELETE FROM game_runs WHERE run_token = '\''${REC_TOK}'\'';"' >/dev/null 2>&1 || true
  fi
  rm -f "$rec_cj" "$rec_body"
  if [[ "$rec_fail" != "0" ]]; then
    echo "=== doroga-api records smoke test FAILED; recent logs ===" >&2
    dc logs --tail 60 doroga-api 2>&1 | tail -n 60 >&2 || true
    exit 1
  fi
  if ! curl --noproxy '*' --fail --silent --show-error --retry 20 --retry-all-errors --retry-delay 2 --max-time 10 \
    http://127.0.0.1:8095/admin/login >/dev/null; then
    echo "=== doroga-admin failed /admin/login healthcheck ===" >&2
    dc logs --tail 60 doroga-admin >&2 || true
    dc exec -T doroga-admin sh -c 'tail -n 40 /var/www/html/storage/logs/laravel.log 2>/dev/null || true' >&2 || true
    exit 1
  fi
  curl --noproxy '*' --insecure --fail --silent --show-error --retry 5 --retry-all-errors --retry-delay 1 --max-time 10 \
    https://127.0.0.1:8093/admin/login >/dev/null

  # 5b. Проверка SPA-оболочки, ассетов, входа и всех JSON-API эндпоинтов админки (секреты не выводятся)
  adm_email=$(grep '^ORCHID_ADMIN_EMAIL=' "$env_file" | head -n 1 | cut -d= -f2- | tr -d '\r' | sed 's/^["'\'']//;s/["'\'']$//' || true)
  adm_pw=$(grep '^ORCHID_ADMIN_PASSWORD=' "$env_file" | head -n 1 | cut -d= -f2- | tr -d '\r' | sed 's/^["'\'']//;s/["'\'']$//' || true)
  if [[ -n "$adm_email" && -n "$adm_pw" ]]; then
    cj=$(mktemp)
    lp=$(mktemp)
    lb=$(mktemp)
    rb=$(mktemp)
    adm_fail=0
    adm_host='https://72.56.126.248:8093'
    adm_curl() {
      curl --noproxy '*' --insecure --silent --resolve 72.56.126.248:8093:127.0.0.1 "$@"
    }

    shell_code=$(adm_curl -c "$cj" -b "$cj" -o "$lp" -w '%{http_code}' "${adm_host}/admin/login" || echo '000')
    printf 'Admin SPA /admin/login -> HTTP %s\n' "$shell_code"
    if [[ "$shell_code" != "200" ]] || grep -q 'Фронтенд админки не найден' "$lp"; then
      printf 'Admin SPA shell check FAILED\n' >&2
      adm_fail=1
    fi

    asset_js=$(grep -oE '/vendor/admin/assets/[^"'\'']+\.js' "$lp" | head -n 1 || true)
    asset_css=$(grep -oE '/vendor/admin/assets/[^"'\'']+\.css' "$lp" | head -n 1 || true)
    for a in "$asset_js" "$asset_css"; do
      if [[ -z "$a" ]]; then
        printf 'Admin SPA missing prebuilt asset reference in shell HTML\n' >&2
        adm_fail=1
      else
        ac=$(adm_curl -o /dev/null -w '%{http_code}' "${adm_host}${a}" || echo '000')
        printf 'Admin asset %s -> HTTP %s\n' "$a" "$ac"
        [[ "$ac" == "200" ]] || adm_fail=1
      fi
    done

    xsrf=$(awk '$6 == "XSRF-TOKEN" {print $7}' "$cj" | tail -n 1 | node -e "const fs=require('fs');const s=fs.readFileSync(0,'utf8').trim();process.stdout.write(s?decodeURIComponent(s):'')" 2>/dev/null || true)
    login_json=$(ADM_EMAIL="$adm_email" ADM_PW="$adm_pw" node -e "process.stdout.write(JSON.stringify({email:process.env.ADM_EMAIL,password:process.env.ADM_PW}))")
    login_code=$(adm_curl -b "$cj" -c "$cj" -o "$lb" -w '%{http_code}' \
      -X POST \
      -H "X-XSRF-TOKEN: ${xsrf}" \
      -H 'Accept: application/json' \
      -H 'Content-Type: application/json' \
      -H "Origin: ${adm_host}" \
      -H "Referer: ${adm_host}/admin/login" \
      --data "$login_json" \
      "${adm_host}/api/admin/auth/login" || echo '000')
    printf 'Admin API login -> HTTP %s\n' "$login_code"
    if [[ "$login_code" != "200" ]] || ! grep -q '"success":true' "$lb"; then
      printf 'Admin API login FAILED: %s\n' "$(head -c 300 "$lb")" >&2
      adm_fail=1
    fi

    # Обновляем XSRF после логина (сессия могла перегенерироваться)
    xsrf=$(awk '$6 == "XSRF-TOKEN" {print $7}' "$cj" | tail -n 1 | node -e "const fs=require('fs');const s=fs.readFileSync(0,'utf8').trim();process.stdout.write(s?decodeURIComponent(s):'')" 2>/dev/null || true)

    for u in \
      /api/admin/system/me \
      /api/admin/system/manifest \
      '/api/admin/dashboard/get?key=overview' \
      '/api/admin/dashboard/widgets?key=overview' \
      /api/admin/game-settings/state \
      /api/admin/leaderboard/state; do
      code=$(adm_curl -b "$cj" -H 'Accept: application/json' -o "$rb" -w '%{http_code}' "${adm_host}${u}" || echo '000')
      printf 'Admin smoke GET %s -> HTTP %s\n' "$u" "$code"
      if [[ "$code" != "200" ]] || ! grep -q '"success":true' "$rb"; then
        printf '  body: %s\n' "$(head -c 260 "$rb")" >&2
        adm_fail=1
      fi
    done

    for u in \
      /api/admin/game-runs/search \
      /api/admin/leaderboard-entries/search; do
      code=$(adm_curl -b "$cj" -X POST \
        -H "X-XSRF-TOKEN: ${xsrf}" \
        -H 'Accept: application/json' \
        -H 'Content-Type: application/json' \
        -H "Origin: ${adm_host}" \
        -H "Referer: ${adm_host}/admin" \
        --data '{"per_page":5}' \
        -o "$rb" -w '%{http_code}' "${adm_host}${u}" || echo '000')
      printf 'Admin smoke POST %s -> HTTP %s\n' "$u" "$code"
      if [[ "$code" != "200" ]] || ! grep -q '"success":true' "$rb"; then
        printf '  body: %s\n' "$(head -c 260 "$rb")" >&2
        adm_fail=1
      fi
    done

    rm -f "$cj" "$lp" "$lb" "$rb"
    if [[ "$adm_fail" != "0" ]]; then
      echo "=== doroga-admin smoke test FAILED; error excerpts ===" >&2
      dc logs doroga-admin 2>&1 | grep -E 'production\.ERROR|#0 |#1 |#2 |#3 |#4 |Exception' | tail -n 30 >&2 || true
      exit 1
    fi
  fi
fi

# 6. Проверка опубликованной статики
curl --noproxy '*' --insecure --fail --silent --show-error --retry 5 --retry-all-errors --retry-delay 1 --max-time 15 \
  "$preview_url" --output served-leaderboard.html
cmp dist/leaderboard.html served-leaderboard.html

printf '%s\n' "$revision" > "$state/revision.tmp"
mv -f "$state/revision.tmp" "$state/revision"
printf 'Doroga deployed %s\n' "$revision"

# Зеркало GitHub: сбой не отменяет выкладку.
mirror_worktree=/root/doroga
if [[ -d "$mirror_worktree/.git" ]]; then
  if [[ -n "$(git -C "$mirror_worktree" status --porcelain 2>/dev/null)" ]]; then
    echo "GitHub mirror skipped: $mirror_worktree has local changes" >&2
  elif timeout 60 git -C "$mirror_worktree" fetch --quiet "$repository" main \
    && timeout 60 git -C "$mirror_worktree" merge --ff-only --quiet FETCH_HEAD \
    && timeout 90 git -C "$mirror_worktree" push --quiet origin main; then
    echo "GitHub synced $revision"
  else
    echo "GitHub mirror failed (deploy ok)" >&2
  fi
fi
