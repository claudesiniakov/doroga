#!/bin/sh
set -eu

cd /var/www/html
# Логи направляем в stderr (видны в docker logs без входа в контейнер)
export LOG_CHANNEL="${LOG_CHANNEL:-stderr}"

# Удаляем дефолтный .env от composer create-project (там APP_NAME=Laravel и DB_CONNECTION=sqlite),
# чтобы все настройки брались строго из переменных окружения Docker Compose.
rm -f .env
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

# Автосоздание/синхронизация первичного администратора Orchid из переменных окружения
if [ -n "${ORCHID_ADMIN_EMAIL:-}" ] && [ -n "${ORCHID_ADMIN_PASSWORD:-}" ]; then
  php -r '
    require "vendor/autoload.php";
    $app = require "bootstrap/app.php";
    $app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
    $email = trim((string) getenv("ORCHID_ADMIN_EMAIL"));
    $name = trim((string) (getenv("ORCHID_ADMIN_NAME") ?: "admin"));
    $pw = (string) getenv("ORCHID_ADMIN_PASSWORD");
    $fallbackPerms = ["platform.index" => true, "platform.systems.roles" => true, "platform.systems.users" => true];
    $perms = $fallbackPerms;
    try {
      if (class_exists(Orchid\Support\Facades\Dashboard::class)) {
        $raw = Orchid\Support\Facades\Dashboard::getAllowAllPermission();
        $arr = is_object($raw) && method_exists($raw, "toArray") ? $raw->toArray() : (is_array($raw) ? $raw : []);
        if (!empty($arr)) $perms = $arr;
      }
    } catch (Throwable $e) {
      fwrite(STDERR, "Warning: getAllowAllPermission failed: " . $e->getMessage() . "\n");
    }
    $u = App\Models\User::where("email", $email)->first();
    if (!$u) {
      $u = new App\Models\User();
      $u->email = $email;
      $u->name = $name;
      $u->password = Illuminate\Support\Facades\Hash::make($pw);
      $u->permissions = $perms;
      $u->save();
      echo "Created Orchid admin: {$email}\n";
    } elseif (empty($u->permissions)) {
      $u->permissions = $perms;
      $u->save();
      echo "Updated Orchid admin permissions: {$email}\n";
    }
  '
fi

php artisan optimize:clear
php artisan config:cache

# НЕ используем `php artisan serve`: в Laravel 11/12 ServeCommand фильтрует переменные окружения
# по белому списку ($passthroughVariables), из-за чего HTTP-воркер теряет APP_KEY/DB_*/APP_NAME
# из Docker Compose и откатывается к дефолтному .env (или падает с 500 при пустом .env).
# Запускаем встроенный PHP-сервер напрямую с тем же router-поведением, что и server.php Laravel.
cat > /tmp/doroga-router.php <<'PHP'
<?php
$public = '/var/www/html/public';
$uri = urldecode(parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/');
if ($uri !== '/') {
    $file = realpath($public . $uri);
    if ($file !== false && str_starts_with($file, $public . DIRECTORY_SEPARATOR) && is_file($file)) {
        return false;
    }
}
$_SERVER['SCRIPT_NAME'] = '/index.php';
$_SERVER['SCRIPT_FILENAME'] = $public . '/index.php';
require $public . '/index.php';
PHP

export PHP_CLI_SERVER_WORKERS="${PHP_CLI_SERVER_WORKERS:-2}"
exec php -S "0.0.0.0:${ORCHID_PORT:-8095}" -t /var/www/html/public /tmp/doroga-router.php
