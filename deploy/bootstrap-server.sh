#!/usr/bin/env bash
set -euo pipefail

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Run with sudo: sudo bash $0" >&2
  exit 1
fi

src_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
env_dir=/etc/doroga
env_file="$env_dir/deploy.env"
nginx_site=/etc/nginx/sites-available/doroga

echo "=== 1. Проверка диска и Docker ==="
df -h /
docker system df || true

echo "=== 2. Очистка неиспользуемого Docker-кэша ==="
docker image prune -f || true
docker builder prune -f || true
df -h /

avail_kb=$(df -Pk / | awk 'NR==2 {print $4}')
if (( avail_kb < 2097152 )); then
  echo "WARNING: на / свободно меньше 2 ГБ! Топ директорий:" >&2
  du -xh --max-depth=2 /var /root /opt 2>/dev/null | sort -hr | head -n 20 >&2
  exit 1
fi

echo "=== 3. Секреты ($env_file) ==="
mkdir -p "$env_dir" /opt/doroga-stack
chmod 700 "$env_dir"
if [[ ! -f "$env_file" ]]; then
  pg_pass=$(openssl rand -base64 24 | tr -dc 'A-Za-z0-9' | head -c 24)
  internal_tok=$(openssl rand -hex 24)
  app_key="base64:$(openssl rand -base64 32)"
  admin_pass=$(openssl rand -base64 24 | tr -dc 'A-Za-z0-9!@#%*' | head -c 18)
  cat > "$env_file" <<EOF
POSTGRES_DB=doroga
POSTGRES_USER=doroga
POSTGRES_PASSWORD=${pg_pass}
INTERNAL_API_TOKEN=${internal_tok}
APP_KEY=${app_key}
DOROGA_COOKIE_SECURE=true
ADMIN_APP_URL=https://72.56.126.248:8093
ORCHID_ADMIN_NAME=admin
ORCHID_ADMIN_EMAIL=admin@absolutins.ru
ORCHID_ADMIN_PASSWORD=${admin_pass}
EOF
  chmod 600 "$env_file"
  chown root:root "$env_file"
  echo "Создан $env_file (chmod 600)."
  echo "=========================================="
  echo "Orchid Admin URL:      https://72.56.126.248:8093/admin"
  echo "Orchid Admin Email:    admin@absolutins.ru"
  echo "Orchid Admin Password: ${admin_pass}"
  echo "=========================================="
else
  echo "$env_file уже существует — оставляем без изменений."
fi

echo "=== 4. Установка doroga-publish и systemd unit ==="
sed -i 's/\r$//' "$src_dir/publish.sh"
install -D -m 755 "$src_dir/publish.sh" /usr/local/libexec/doroga-publish
install -m 644 "$src_dir/doroga-deploy.service" /etc/systemd/system/doroga-deploy.service
systemctl daemon-reload

echo "=== 5. Бэкап старой SQLite-базы (отключение doroga-records.service выполнит publish.sh перед стартом Java API) ==="
if [[ -f /var/lib/private/doroga-records/records.sqlite ]]; then
  cp -a /var/lib/private/doroga-records/records.sqlite /var/lib/private/doroga-records/records.sqlite.bak-"$(date +%Y%m%d%H%M%S)" || true
  echo "Бэкап SQLite создан."
fi

echo "=== 6. Готово! ==="
echo "Теперь можно пушить main в GitHub — doroga-github-sync.timer подтянет релиз за 15 секунд."
echo "Лог деплоя: journalctl -u doroga-deploy.service -f"
