# AGENTS.md — Правила проекта «ОСАГО the game» (`doroga`)

## Стек и архитектура
- **Движок и сборка:** Three.js + TypeScript + Vite (`npm run build` запускает `tsc --noEmit && vite build`, собирает `/` и `/leaderboard`).
- **Бэкенд и админка (готовы к деплою в `deploy/docker-compose.yml`):**
  - `backend-java/`: Java 17 + Spring Boot 3.4 + PostgreSQL 16 (Flyway) + Caffeine Cache — динамические конфиги (`/api/config`), телеметрия заездов и склейка сессия+email (`/api/runs`), лидерборд Топ-50 с ежедневным пересчётом в 12:00 МСК и отсрочкой 1 день (`/api/leaderboard`), курс ЦБ (`/api/cbr-rate`), внутренний API сброса кеша и пересчёта.
  - `admin-orchid/`: Laravel 11 + Orchid Platform 14 (PHP) — настройки цен/штрафов/СТО, список и детальная карточка заездов (ДТП, КБМ, ср. скорость, монеты, полисы по годам), модерация/цензурирование лидерборда.
- **Локальный dev-сервер (Non-Negotiable):** НИКОГДА не занимать порт `5173` (на нём работает другая игра). Для `doroga` всегда использовать порт **`5188`** (`vite.config.ts`: `server.port = 5188`, `preview.port = 4188`).
- **Аудио:** Web Audio API (`src/audio.ts`) + студийные сэмплы в `public/audio/*.mp3` (коммерчески чистые: Adobe Royalty-Free / Kenney CC0 / Own; см. `docs/audio/CREDITS.md`).
- **Рендер и производительность:** 60 FPS приоритет на мобильных (iOS Safari / Android Chrome) и слабых ноутбуках.
  - Все процедурные текстуры считаются в Web Worker (`src/texture-worker.ts`).
  - Не добавлять тяжёлый `backdrop-filter: blur(...)` в HUD на touch-устройствах (`@media (pointer: coarse)`).
  - В игровом цикле (`update`) избегать покадровых аллокаций (`new Vector3`, `new Matrix4`, `new Set`, замыканий).
  - Новые 3D-эффекты (`src/vfx.ts`) должны использовать пулы `InstancedMesh` / `Points` с минимальным числом draw calls.

## Визуальное направление и тексты
- **Тема UI (Figma Design System — `docs/ui/figma-spec.json`, `docs/ui/figma-nodes-full.json`, `docs/ui/figma-grid.json`):** тёмное полупрозрачное флотское стекло (`rgba(9, 33, 53, 0.60)` + `backdrop-filter: blur(24px)`) на главном меню и HUD с 12-колоночной сеткой и пропорциональным масштабом `--u` (`1280×714` → `1920×1080+`), небесно-голубые глянцевые pill-CTA (`#3CB3E7` / `#156AC0`, 4×4 mesh-градиент из Figma) с иконкой руля, золотые бейджи монет и подсказок (`#DD8907` / `#F6CC44`), чисто-белые правые drawer-панели (`#FFFFFF`, `border-radius: 24px`, 6 колонок + 40u) с верхним радиальным свечением (`#AFE6FF` инфо / `#FFC6AF` опасность), оригинальные шрифты из Figma — `Normalidad` Compact Black (900) и `Suisse Intl` (400/500/600/700) в `public/fonts/`. Важно: `-webkit-backdrop-filter` всегда писать ПЕРЕД стандартным `backdrop-filter` (иначе Vite 8 LightningCSS вырезает стандартное свойство), а на `Normalidad` отключать `tabular-nums` (`tnum=0`). Главный экран Года 1 показывает статичный арт из Figma (`GT белая` / `GT чёрная` в `public/ui/menu-bg-*-desktop.webp` и `menu-bg-*.webp` с точным кропом под макет), а кнопка «Поехали» через синий круглый переход (`ЗАГРУЖАЕМ`) запускает живой 3D-заезд и продление Года 2+ поверх трассы.
- **Иконки:** единый векторный SVG-набор из Figma (`public/ui/icons/*.svg`, обёрнутый через `src/icons.ts`), никаких разношёрстных системных эмодзи в HUD и баннерах.
- **Тексты:** вежливое обращение на «вы», лаконичный и живой русский язык без канцелярита; терминология по `docs/writing/glossary.md`. Образовательные факты (лимиты ОСАГО 400 000 / 500 000 ₽, таблица КБМ, статьи КоАП 12.37 / 12.25 / 19.3) сохраняются точными.

## Скиллы проекта (`.agents/skills/`)
- `skill-learner` — замкнутое самообучение (`learn.mjs`): разбор провалов критика/владельца, визуальная доска BAD vs GOOD, авто-компиляция `.agents/rules/learned-*.md` и эскалация рецидивов в исполняемые гейты.
- `threejs-web-qa` — кроссплатформенный видео-QA (`web-qa.mjs`) и независимый 3D-критик автомобиля (`vehicle-qa.mjs` → Unprimed 3D Vehicle Critic).
- `threejs-visual-polish` — 3D look-dev, материалы, свет, IBL, мобильный WebGL.
- `arcade-vehicle-handling` — физика перестроений между полосами, подвеска, chase-камера.
- `product-design-director` — 1-в-1 переработка UI по Figma v8.0 (`figma-replace`), полный глубокий дамп канонических страниц Figma API (`figma-dump`, включая полные `fills/strokes/effects/opacity/padding/gap` и индекс используемых `COMPONENT_SET` в `docs/ui/figma-components.json` без экранов `Drafts`), строгий гейт 100%-го покрытия фреймов (`frame-coverage` v8.0: 56/56 фреймов + 3/3 `COMPONENT_SET` + 483 правила с учётом `xy`/`pad`/`gap`/`text` по `docs/ui/figma-node-map.json`), **100% автоматический рекурсивный `tree-diff` по всем 56/56 фреймам обеих страниц** (реальные `node.padding`/`node.gap`, `fontSize`/`lineHeight`, иконки/треки и 6 фреймов переходов, 1318 узлов), исчерпывающий `node-diff` v8.0 (**880 проверок**: все внутренние узлы + `OPTICAL_INK_PARITY` (`FONT_HHEA_OVERRIDE` + 16 попиксельных замеров реальных чернил `inkCenterY` против Figma PNG ≤1.5px) + `TRANSITIONS_CHECK` (старт синего круга `#loading.wipe-in` Desktop+Mobile, 0px скачка вкладок, 7 шагов КБМ, mute Паузы, педаль газа, скрытый `.gas-fill` в свёрнутом состоянии, сохранение `.brake-txt`, закрытие тоста) на `1280×714` + `1920×1080 @1.5x` + `390×844` + `HUD_NO_OVERLAP` + `NO_TNUM_ON_DISPLAY` + 10 живых Playwright проверок `hover`/`pressed`/`active`/`disabled`), 3-панельные тепловые карты 1:1 desktop+mobile (`pixel-diff`, 46 регионов), `ui-qa.mjs` (172 состояния + видео + `DRAWER_CTA_NO_CLIP` + `DRAWER_TITLE_NO_CLIP`) и Unprimed Blind Figma-Fidelity & UI Critic v8.0.
- `game-design` — кор-луп, баланс, pacing, ощущение игры (Near Miss, прогрессия года).
- `game-writer` — редактура, линтер `writer.mjs`, глоссарий и слепой тест текстов.
- `game-art` — арт-дирекшн и генерация/проверка графики.
- `godot-game-audio` — pure-Node аудио-лаборатория (`audio.mjs`), студийные паки Adobe/Kenney, `listen sweep` и Blind Audio Critic.
- `godot-vfx-juice` — стандарты feel-budget, читаемости VFX и WCAG-безопасности вспышек.
- `arch-docs` — архитектурная фаза агентской разработки (1-в-1 база знаний: `БА`/`СА`/`АРХ`/`Р`/`К`, требования, сверка с кодом, ADR, паспорт с C4 PlantUML и отчёт прогона).

## Замкнутый контроль качества и самообучение (Non-Negotiable)
1. **Concept-First Visual Bench:** Перед крупной правкой 3D-модели, визуала или UI сверяйся с `docs/references/visual-bench/` и `docs/ui/figma-bench/` (при переработке UI по Figma).
2. **Никакого самоодобрения 3D-моделей, видео и UI:**
   - 3D-модель машины проходит `vehicle-qa.mjs capture --video` → `critic-init` → изолированный субагент **Unprimed 3D Vehicle Critic** (`SHIP` только при `0 blockers, 0 majors`).
   - Крупная переработка или замена UI по Figma проходит `ui-qa.mjs frame-coverage` (56/56 фреймов + 3/3 `COMPONENT_SET`) → `ui-qa.mjs legacy-check` → `ui-qa.mjs tree-diff` (v8.0: 100% рекурсивный обход всех 56/56 фреймов обеих страниц, 0 FAIL) → `ui-qa.mjs node-diff --wave all` (v8.0: 880 проверок — все внутренние узлы + `OPTICAL_INK_PARITY` + `TRANSITIONS_CHECK` на `1280×714` + `1920×1080 @1.5x` + `390×844` + `HUD_NO_OVERLAP` + `NO_TNUM_ON_DISPLAY` + 10 Playwright hover/pressed/disabled) → `ui-qa.mjs pixel-diff --wave all` (desktop + mobile) → `ui-qa.mjs capture --video` → `ui-qa.mjs sheets` → `critic-init` → изолированный субагент **Unprimed Blind Figma-Fidelity & UI Critic v8.0** (`SHIP` только при `0 blockers, 0 majors`).
3. **Closed-Loop Self-Learning (`skill-learner`):** Каждый `REJECT`/`FIX_FIRST` или брак от владельца фиксируется через `learn.mjs ingest` + `compile` с `--bad` кадром, а после прохождения критика закрывается через `learn.mjs prove --good`.

## Обязательная проверка перед сдачей
1. `npm run build` — 0 ошибок TypeScript и сборки.
2. Визуальная проверка скриншотов (десктоп `1280×720` + мобильный `390×844` и `844×390`) и живых видео через `web-qa.mjs --video` + `read_file`.
3. Прогон встроенных тестов `shot=sim`, `shot=nan`, `shot=nanall`, `shot=blink`, `shot=exitsim`, `shot=repair`, `shot=pit`, `shot=fixes` и проверка `/leaderboard`.

## Пайплайн на коммит и пуш (Non-Negotiable)
1. **Не добавлять временные папки QA** (`.qa-shots/`, `.qa-ui/`, `.qa-vehicle/`) в коммит — проверять `git status --short` перед `git add`.
2. **Формат commit message (строго на английском, как в истории `main`):**
   - Первая строка — короткий imperative summary (до 72 символов), например: `Rework EV audio, balance economy, and refine highway gameplay`
   - Пустая строка
   - Маркированный список по подсистемам (`- Area & topic: concise technical summary`), завершая строкой `- QA & self-learning: ...` (тесты, вердикт слепых критиков, закрытые уроки `L-XXX`).
3. **Пуш:** `git push origin main`.
4. **Пост-пуш сводка для владельца (на русском, компактно для пересылки в чат):**
   - Заголовок: `Закатилось обновление`
   - Пустая строка + `Что сделал:`
   - Короткий компактный список изменений в живом телеграфном стиле («добавил …», «поменял …», «поправил …», «убрал …»), без канцелярита и лишней воды.

---

## Выученные уроки (авто-компилируемая память `skill-learner`)

@[learned-visual](.agents/rules/learned-visual.md)

@[learned-engineering](.agents/rules/learned-engineering.md)
