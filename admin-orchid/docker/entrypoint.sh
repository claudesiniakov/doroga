#!/bin/sh
set -eu

cd /var/www/html
touch .env

if [ -z "${APP_KEY:-}" ]; then
  php artisan key:generate --force
fi

# Ждём доступность PostgreSQL (до 60 с)
i=0
until php -r 'try { new PDO("pgsql:host=".getenv("DB_HOST").";port=".getenv("DB_PORT").";dbname=".getenv("DB_DATABASE"), getenv("DB_USERNAME"), getenv("DB_PASSWORD")); exit(0); } catch (Throwable $e) { exit(1); }' 2>/dev/null; do
  i=$((i + 1))
  if [ "$i" -ge 30 ]; then
    echo "PostgreSQL is not reachable after 60s" >&2
    exit 1
  fi
  sleep 2
done

# Миграции Laravel/Orchid (игровые таблицы создаёт Flyway в doroga-api)
php artisan migrate --force

# Автосоздание первичного администратора Orchid из переменных окружения (если ещё не создан)
if [ -n "${ORCHID_ADMIN_EMAIL:-}" ] && [ -n "${ORCHID_ADMIN_PASSWORD:-}" ]; then
  php artisan orchid:admin "${ORCHID_ADMIN_NAME:-admin}" "$ORCHID_ADMIN_EMAIL" "$ORCHID_ADMIN_PASSWORD" || true
fi

php artisan optimize:clear
exec php artisan serve --host=0.0.0.0 --port="${ORCHID_PORT:-8095}"
