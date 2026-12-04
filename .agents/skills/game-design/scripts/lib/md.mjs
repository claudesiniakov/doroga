// Minimal Markdown reading for design docs: headings, tables, links, placeholders. Line-based on purpose:
// design docs are hand-written and we only need what is checkable.
import { readdirSync, statSync, readFileSync } from 'node:fs';
import { join, extname } from 'node:path';

export function listMarkdown(dir, { maxDepth = 4 } = {}) {
  const out = [];
  const walk = (d, depth) => {
    let entries = [];
    try { entries = readdirSync(d); } catch { return; }
    for (const e of entries) {
      if (e.startsWith('.') || e === 'node_modules') continue;
      const p = join(d, e);
      let st; try { st = statSync(p); } catch { continue; }
      if (st.isDirectory()) { if (depth < maxDepth) walk(p, depth + 1); } else if (extname(e).toLowerCase() === '.md') out.push(p);
    }
  };
  walk(dir, 0);
  return out.sort();
}

export const readText = (p) => readFileSync(p, 'utf8').replace(/^﻿/, '');

// Removes fenced code blocks (their content is not prose to lint).
export function stripCode(text) {
  return text.replace(/```[\s\S]*?```/g, (m) => m.replace(/[^\n]/g, ' '));
}

export function headings(text) {
  const out = [];
  stripCode(text).split(/\r?\n/).forEach((l, i) => {
    const m = l.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (m) out.push({ level: m[1].length, text: m[2].trim(), line: i + 1 });
  });
  return out;
}

// Section body under the first heading matching re (until the next heading of same or higher level).
export function section(text, re) {
  const lines = text.split(/\r?\n/);
  const hs = headings(text);
  const h = hs.find((x) => re.test(x.text));
  if (!h) return null;
  const end = hs.find((x) => x.line > h.line && x.level <= h.level);
  return { heading: h, body: lines.slice(h.line, end ? end.line - 1 : lines.length).join('\n') };
}

// Pipe tables -> [{ header: [...], rows: [[...]], line }]
export function tables(text) {
  const lines = stripCode(text).split(/\r?\n/);
  const out = [];
  for (let i = 0; i < lines.length - 1; i++) {
    if (!/^\s*\|.*\|\s*$/.test(lines[i]) || !/^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) continue;
    const cells = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
    const t = { header: cells(lines[i]), rows: [], line: i + 1 };
    let j = i + 2;
    while (j < lines.length && /^\s*\|.*\|\s*$/.test(lines[j])) { t.rows.push({ cells: cells(lines[j]), line: j + 1 }); j++; }
    out.push(t);
    i = j - 1;
  }
  return out;
}

export function links(text) {
  const out = [];
  stripCode(text).split(/\r?\n/).forEach((l, i) => {
    for (const m of l.matchAll(/(?<!!)\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) out.push({ text: m[1], href: m[2], line: i + 1 });
  });
  return out;
}

// Placeholders "awaiting approval": [1.12], [5–8], [7] (square brackets around something numeric, not a link,
// not a checkbox). Also TBD / TODO / ??? markers.
export function placeholders(text) {
  const out = [];
  stripCode(text).split(/\r?\n/).forEach((l, i) => {
    for (const m of l.matchAll(/\[([^\]\n]{1,40})\](?!\()/g)) {
      const inner = m[1].trim();
      if (/^[ xX]$/.test(inner)) continue; // task checkbox
      if (/\d/.test(inner) && !/^\^/.test(inner)) out.push({ kind: 'number', text: m[0], line: i + 1 });
    }
    for (const m of l.matchAll(/\b(TBD|TODO|FIXME)\b|\?\?\?/g)) out.push({ kind: 'todo', text: m[0], line: i + 1 });
  });
  return out;
}

export const plain = (s) => String(s).replace(/\*\*|__|`|\*|_/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').trim();
// First number in a cell (handles 1 234, 1,5 decimal comma, ×, %, ranges -> first value)
export function firstNumber(s) {
  const m = plain(s).replace(/(\d)[  ](?=\d{3}\b)/g, '$1').match(/-?\d+(?:[.,]\d+)?/);
  return m ? Number(m[0].replace(',', '.')) : null;
}
