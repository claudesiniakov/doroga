# AGENTS.md — Правила проекта «ОСАГО the game» (`doroga`)

## Стек и архитектура
- **Движок и сборка:** Three.js + TypeScript + Vite (`npm run build` запускает `tsc --noEmit && vite build`).
- **Локальный dev-сервер (Non-Negotiable):** НИКОГДА не занимать порт `5173` (на нём работает другая игра). Для `doroga` всегда использовать порт **`5188`** (`vite.config.ts`: `server.port = 5188`, `preview.port = 4188`).
- **Аудио:** Web Audio API (`src/audio.ts`) + студийные сэмплы в `public/audio/*.mp3` (коммерчески чистые: Adobe Royalty-Free / Kenney CC0 / Own; см. `docs/audio/CREDITS.md`).
- **Рендер и производительность:** 60 FPS приоритет на мобильных (iOS Safari / Android Chrome) и слабых ноутбуках.
  - Все процедурные текстуры считаются в Web Worker (`src/texture-worker.ts`).
  - Не добавлять тяжёлый `backdrop-filter: blur(...)` в HUD на touch-устройствах (`@media (pointer: coarse)`).
  - В игровом цикле (`update`) избегать покадровых аллокаций (`new Vector3`, `new Matrix4`, `new Set`, замыканий).
  - Новые 3D-эффекты (`src/vfx.ts`) должны использовать пулы `InstancedMesh` / `Points` с минимальным числом draw calls.

## Визуальное направление и тексты
- **Тема UI (Figma Design System — `docs/ui/figma-spec.json`):** тёмное полупрозрачное флотское стекло (`rgba(9, 33, 53, 0.72)`) на главном меню и HUD, небесно-голубые глянцевые pill-CTA (`#3CB3E7` / `#1368BC`) с иконкой руля, золотые бейджи монет и подсказок (`#DD8907` / `#FBE367`), чисто-белые правые drawer-панели (`#FFFFFF`, `border-radius: 24px`) с верхним радиальным свечением (`#AFE6FF` инфо / `#FFC6AF` опасность), шрифты `Rubik` (700/800) и `Golos Text` (400–700) из `public/fonts/`. Главный экран Года 1 показывает статичный арт из Figma (`GT белая` / `GT чёрная` в `public/ui/menu-bg-*-desktop.webp` и `menu-bg-*.webp` с точным кропом под макет), а кнопка «Поехали» через синий круглый переход (`ЗАГРУЖАЕМ`) запускает живой 3D-заезд и продление Года 2+ поверх трассы.
- **Иконки:** единый векторный SVG-набор из Figma (`public/ui/icons/*.svg`, обёрнутый через `src/icons.ts`), никаких разношёрстных системных эмодзи в HUD и баннерах.
- **Тексты:** вежливое обращение на «вы», лаконичный и живой русский язык без канцелярита; терминология по `docs/writing/glossary.md`. Образовательные факты (лимиты ОСАГО 400 000 / 500 000 ₽, таблица КБМ, статьи КоАП 12.37 / 12.25 / 19.3) сохраняются точными.

## Скиллы проекта (`.agents/skills/`)
- `skill-learner` — замкнутое самообучение (`learn.mjs`): разбор провалов критика/владельца, визуальная доска BAD vs GOOD, авто-компиляция `.agents/rules/learned-*.md` и эскалация рецидивов в исполняемые гейты.
- `threejs-web-qa` — кроссплатформенный видео-QA (`web-qa.mjs`) и независимый 3D-критик автомобиля (`vehicle-qa.mjs` → Unprimed 3D Vehicle Critic).
- `threejs-visual-polish` — 3D look-dev, материалы, свет, IBL, мобильный WebGL.
- `arcade-vehicle-handling` — физика перестроений между полосами, подвеска, chase-камера.
- `product-design-director` — 1-в-1 переработка UI по Figma (`figma-replace`), полная зачистка старого CSS/иконок, экстраполяция недорисованных экранов, `ui-qa.mjs` (24 состояния × 3 вьюпорта + контакт-листы) и Unprimed Blind Figma-Fidelity & UI Critic.
- `game-design` — кор-луп, баланс, pacing, ощущение игры (Near Miss, прогрессия года).
- `game-writer` — редактура, линтер `writer.mjs`, глоссарий и слепой тест текстов.
- `game-art` — арт-дирекшн и генерация/проверка графики.
- `godot-game-audio` — pure-Node аудио-лаборатория (`audio.mjs`), студийные паки Adobe/Kenney, `listen sweep` и Blind Audio Critic.
- `godot-vfx-juice` — стандарты feel-budget, читаемости VFX и WCAG-безопасности вспышек.

## Замкнутый контроль качества и самообучение (Non-Negotiable)
1. **Concept-First Visual Bench:** Перед крупной правкой 3D-модели, визуала или UI сверяйся с `docs/references/visual-bench/` и `docs/ui/figma-bench/` (при переработке UI по Figma).
2. **Никакого самоодобрения 3D-моделей, видео и UI:**
   - 3D-модель машины проходит `vehicle-qa.mjs capture --video` → `critic-init` → изолированный субагент **Unprimed 3D Vehicle Critic** (`SHIP` только при `0 blockers, 0 majors`).
   - Крупная переработка или замена UI по Figma проходит `ui-qa.mjs legacy-check` → `ui-qa.mjs capture --video` → `ui-qa.mjs sheets` → `critic-init` → изолированный субагент **Unprimed Blind Figma-Fidelity & UI Critic** (`SHIP` только при `0 blockers, 0 majors`).
3. **Closed-Loop Self-Learning (`skill-learner`):** Каждый `REJECT`/`FIX_FIRST` или брак от владельца фиксируется через `learn.mjs ingest` + `compile` с `--bad` кадром, а после прохождения критика закрывается через `learn.mjs prove --good`.

## Обязательная проверка перед сдачей
1. `npm run build` — 0 ошибок TypeScript и сборки.
2. Визуальная проверка скриншотов (десктоп `1280×720` + мобильный `390×844` и `844×390`) и живых видео через `web-qa.mjs --video` + `read_file`.
3. Прогон встроенных тестов `shot=sim`, `shot=nan`, `shot=nanall`, `shot=blink`, `shot=exitsim`, `shot=repair`, `shot=pit`, `/proto.html`.

## Пайплайн на коммит и пуш (Non-Negotiable)
1. **Не добавлять временные папки QA** (`.qa-shots/`, `.qa-ui/`) в коммит — проверять `git status --short` перед `git add`.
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
