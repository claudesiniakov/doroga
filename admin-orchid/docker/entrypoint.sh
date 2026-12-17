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

# Миграции Laravel и dskripchenko/laravel-admin (игровые таблицы создаёт Flyway в doroga-api)
php artisan migrate --force

# Автосоздание/синхронизация первичного суперадминистратора из переменных окружения
# (переиспользуем ORCHID_ADMIN_* из /etc/doroga/deploy.env без ручной правки на сервере;
#  пароль существующего пользователя не перезаписывается).
if [ -n "${ORCHID_ADMIN_EMAIL:-}" ] && [ -n "${ORCHID_ADMIN_PASSWORD:-}" ]; then
  php -r '
    require "vendor/autoload.php";
    $app = require "bootstrap/app.php";
    $app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
    $email = trim((string) getenv("ORCHID_ADMIN_EMAIL"));
    $name = trim((string) (getenv("ORCHID_ADMIN_NAME") ?: "admin"));
    $pw = (string) getenv("ORCHID_ADMIN_PASSWORD");
    $modelClass = (string) config("admin.auth.model", Dskripchenko\LaravelAdmin\Models\AdminUser::class);
    $role = Dskripchenko\LaravelAdmin\Permission\Models\Role::query()->firstOrCreate(
      ["slug" => "super-admin"],
      ["name" => "Super Admin", "permissions" => ["*"], "is_system" => true]
    );
    $u = $modelClass::query()->where("email", $email)->first();
    if (!$u) {
      $u = new $modelClass();
      $u->forceFill([
        "name" => $name,
        "email" => $email,
        "password" => Illuminate\Support\Facades\Hash::make($pw),
        "is_active" => true,
        "locale" => "ru",
        "theme" => "light",
      ])->save();
      echo "Created admin user: {$email}\n";
    }
    if (method_exists($u, "assignRole")) {
      $u->assignRole($role);
      echo "Ensured super-admin role for: {$email}\n";
    }
  '
fi

php artisan optimize:clear
php artisan config:cache

# НЕ используем `php artisan serve`: в Laravel 11/12 ServeCommand фильтрует переменные окружения
# по белому списку ($passthroughVariables), из-за чего HTTP-воркер теряет APP_KEY/DB_*/APP_NAME
# из Docker Compose. Запускаем встроенный PHP-сервер напрямую с тем же router-поведением.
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
