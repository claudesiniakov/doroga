---
name: skill-learner
description: "Closed-loop self-learning engine for 3D Three.js game-dev skills in doroga. Ingests failures from Unprimed Blind Critics (3D vehicle, live video, world, handling, UI, copy, audio) or user rejections («выглядит всрато»), records concrete root causes and BAD-vs-GOOD visual cases in docs/learning/lessons-registry.json, compiles compact anti-regression rules into .agents/rules/learned-*.md, tracks recurrences, and escalates repeated mistakes into executable CLI/mesh/QA gates so skills never repeat the same bad output."
metadata:
  version: 1.0.0
---

# Skill Learner: Ошибка критика → Постоянный иммунитет (`doroga`)

Задача — сделать так, чтобы **ни один провал, забракованный критиком или владельцем, не повторился в следующей итерации**.

## Когда ОБЯЗАТЕЛЬНО активировать этот скилл
1. Любой независимый критик (`vehicle-qa`, `web-qa`, `art critic`, `writer blind`, `audio critic`) вернул **`FIX_FIRST`** или **`REJECT`**.
2. Владелец проекта забраковал результат («выглядит всрато», «нереалистично», «опять нечитаемо»).
3. После успешного исправления, которое прошло повторную проверку **независимого слепого критика (`SHIP`)** → обязательно закрыть урок через `learn.mjs prove --id <L-XXX> --good <эталон.png>`!

## 4 нерушимых правила обучения
1. **Конкретика вместо лозунгов:** Никаких «делать красивее». Только проверяемые инженерные/визуальные правила.
2. **Визуальные доказательства:** Всегда привязывай `--bad <кадр_провала.png>`, а после `SHIP` — `--good <эталонный_кадр.png>`. `learn.mjs compile` собирает HTML-доску `docs/learning/visual-cases/index.html` («Wall of Shame vs Gold Standard»).
3. **Защита бюджета контекста:** `.agents/rules/learned-visual.md` и `.agents/rules/learned-engineering.md` ограничены бюджетом **< 6 000 байт** каждый.
4. **Правило 2-го рецидива (Escalation to Code Gate):** При `recurrence_count >= 2` (`RECURRED`) обязателен исполняемый детектор/тест в `--gate`.

## CLI команды (`node .agents/skills/skill-learner/scripts/learn.mjs ...`)
- `learn.mjs init`
- `learn.mjs ingest --domain <vehicle|world|handling|ui|video|copy|audio|perf|code> --tag <slug> --source <src> --symptom "..." --cause "..." --rule "..." [--bad <png>] [--good <png>] [--gate "<cmd>"]`
- `learn.mjs ingest-verdict --file <critic-verdict.json> --domain <vehicle|video|ui>`
- `learn.mjs prove --id <L-001> [--good <png>] [--gate "<cmd>"]`
- `learn.mjs compile`
- `learn.mjs brief [--hook]`
- `learn.mjs audit`
