export const MAX_NICKNAME_LENGTH = 24;
export const MAX_EMAIL_LENGTH = 120;

export interface RecordEntry {
  nickname: string;
  id: number;
  durationMs: number;
}

const endpoint = './api/records?metric=time';

export async function loadRecords(): Promise<RecordEntry[]> {
  const response = await fetch(endpoint, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error('Не удалось загрузить рекорды');
  return response.json();
}

async function postRecord(body: object) {
  const response = await fetch(endpoint, {
    method: 'POST',
    signal: AbortSignal.timeout(8000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    let reason = '';
    try {
      const data = await response.json();
      if (typeof data?.reason === 'string') reason = data.reason;
    } catch { /* тело не JSON — оставляем общее сообщение */ }
    throw new Error(reason || 'Не удалось сохранить результат');
  }
  return response.json();
}

export async function startRecordRun(): Promise<string> {
  const { run } = await postRecord({ action: 'start' });
  if (typeof run !== 'string' || !/^[a-f0-9]{32}$/.test(run)) throw new Error('Заезд не зарегистрирован');
  return run;
}

export async function finishRecordRun(run: string, durationMs: number): Promise<void> {
  await postRecord({ action: 'finish', run, durationMs });
}

export async function saveRecord(nickname: string, run: string, email?: string): Promise<{ place: number; id: number }> {
  const payload: { action: string; run: string; nickname: string; email?: string } = { action: 'submit', run, nickname };
  const cleanEmail = (email || '').trim();
  if (cleanEmail) payload.email = cleanEmail;
  return postRecord(payload);
}

const daysFormat = new Intl.NumberFormat('ru', { style: 'unit', unit: 'day', unitDisplay: 'long' });

export function formatRecordDays(durationMs: number) {
  // Одна секунда активного заезда соответствует одному игровому дню.
  return daysFormat.format(Math.floor(durationMs / 1000));
}
