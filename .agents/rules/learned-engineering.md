# Выученные уроки: Физика, Управляемость, Перфоманс и Код

> Авто-скомпилировано `skill-learner` (2026-12-05). Не редактируй вручную — используй `learn.mjs`.

- **L-013 (perf/bent-normal-foliage-and-pixel-budget-drs)** **[PROVEN]**: Cap render resolution via maxPixels budget + smooth DRS (low<=0.78MP, med<=1.22MP, high<=2.08MP), use 3-pass quarter-res Dual-Kawase bloom, cast traffic shadows only from car body shells, and lock faceDirection=1.0 on DoubleSide bent-normal foliage cards. _Гейт:_ `web-qa.mjs --video (Mobile low 110 FPS, Desktop high 61 FPS, Forest 8.8/10, Critic R2 SHIP 8.9/10)`. _Визуал:_ BAD=`docs/learning/visual-cases/L-013_bad.png` GOOD=`docs/learning/visual-cases/L-013_good.png`
