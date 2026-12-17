import './ui/tokens.css';
import './ui/base.css';
import './ui/leaderboard.css';
import { formatRecordDays, loadLeaderboard } from './records';

const TROPHIES = ['./ui/trophy-gold.webp', './ui/trophy-silver.webp', './ui/trophy-bronze.webp'] as const;

function fmtMsk(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Moscow',
  }).format(d);
}

async function init() {
  const statusEl = document.getElementById('lbStatus')!;
  const listEl = document.getElementById('lbList')!;
  const metaEl = document.getElementById('lbMeta')!;

  try {
    const { updatedAt, entries } = await loadLeaderboard();
    if (updatedAt) {
      const formatted = fmtMsk(updatedAt);
      if (formatted) {
        metaEl.textContent = `Последнее обновление: ${formatted} МСК`;
        metaEl.hidden = false;
      }
    }
    if (!entries.length) {
      statusEl.textContent = 'В\u00A0рейтинге пока пусто. Завершите заезд и\u00A0сохраните результат.';
      statusEl.hidden = false;
      listEl.hidden = true;
      return;
    }

    const nodes = entries.slice(0, 50).map((entry, idx) => {
      const rank = entry.rank ?? idx + 1;
      const daysText = formatRecordDays(entry.durationMs);
      if (rank <= 3) {
        const card = document.createElement('div');
        card.className = `lb-podium rank-${rank}`;
        card.setAttribute('role', 'listitem');
        const img = document.createElement('img');
        img.className = 'lb-trophy';
        img.src = TROPHIES[rank - 1];
        img.alt = '';
        img.setAttribute('aria-hidden', 'true');
        const name = document.createElement('span');
        name.className = 'lb-podium-name';
        name.textContent = entry.display;
        const days = document.createElement('span');
        days.className = 'lb-podium-days';
        days.textContent = daysText;
        card.append(img, name, days);
        return card;
      }
      const row = document.createElement('div');
      row.className = 'lb-row';
      row.setAttribute('role', 'listitem');
      const rEl = document.createElement('span');
      rEl.className = 'lb-rank';
      rEl.textContent = String(rank);
      const nEl = document.createElement('span');
      nEl.className = 'lb-name';
      nEl.textContent = entry.display;
      const dEl = document.createElement('span');
      dEl.className = 'lb-days';
      dEl.textContent = daysText;
      row.append(rEl, nEl, dEl);
      return row;
    });

    listEl.replaceChildren(...nodes);
    statusEl.hidden = true;
    listEl.hidden = false;
  } catch {
    statusEl.textContent = 'Не\u00A0удалось загрузить рейтинг. Попробуйте позже.';
    statusEl.hidden = false;
    listEl.hidden = true;
  }
}

void init();
