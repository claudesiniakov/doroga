# Развёртывание бэкенда (Java 17) и админки (Laravel Orchid + PostgreSQL)

## Состав стека (`deploy/docker-compose.yml`)
1. **`postgres`** — PostgreSQL 16 (единая БД `doroga` с volume `doroga_pg_data`).
2. **`doroga-api`** (`backend-java/`, порт `127.0.0.1:8094`) — Spring Boot 3.4 (Java 17), Flyway-миграции (`V1__init.sql`), Caffeine-кэш, API `/api/config`, `/api/records`, `/api/runs/*`, `/api/leaderboard`, `/api/cbr-rate` и ежедневный планировщик Топ-50 (`12:00 МСК`, отсрочка `1 день`, склейка по `doroga_sid` cookie + `email`, маскирование email).
3. **`doroga-admin`** (`admin-orchid/`, порт `127.0.0.1:8095`) — Laravel 11 + Orchid Platform 14:
   - **Настройки игры** (`/admin/settings`): ОСАГО, каско, штрафы (ст. 12.37, ч. 2/4 ст. 12.25), тарифы СТО (ремонт, зарядка, эвакуация) с мгновенным сбросом кэша Java API.
   - **Заезды игроков** (`/admin/runs`): поиск и фильтрация по cookie/email, просмотр ДТП, КБМ, средней скорости, собранных монет и разбивки полисов по каждому году (`game_run_years`) + склейка заездов игрока.
   - **Турнирная таблица** (`/admin/leaderboard`): просмотр опубликованного Топ-50 и всех кандидатов, цензура отображаемой строки, скрытие записи, ручной пересчёт витрины.

## Запуск на сервере
```bash
# 1. Скопировать и заполнить переменные окружения
cp deploy/.env.example deploy/.env
# Указать надёжные POSTGRES_PASSWORD, INTERNAL_API_TOKEN, ORCHID_ADMIN_EMAIL, ORCHID_ADMIN_PASSWORD

# 2. Поднять PostgreSQL, Java API и админку Orchid
docker compose --env-file deploy/.env -f deploy/docker-compose.yml up -d --build

# 3. Проверить готовность
curl -s http://127.0.0.1:8094/actuator/health
curl -s http://127.0.0.1:8094/api/config
curl -s http://127.0.0.1:8094/api/leaderboard

# 4. Обновить конфиг Nginx и перезагрузить
sudo cp deploy/nginx.conf /etc/nginx/sites-available/doroga
sudo nginx -t && sudo systemctl reload nginx
```

## Полезные ссылки после деплоя
- Игра: `https://<host>:8093/`
- Публичный лидерборд Топ-50 (без запуска игры): `https://<host>:8093/leaderboard`
- Админка Orchid: `https://<host>:8093/admin`
