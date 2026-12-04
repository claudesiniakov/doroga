// market: Steam genre odds, wishlist maths and mobile benchmarks from data/market.json (dated snapshot).
//   design market [--genre g]                         genre hit rates + principles
//   design market wishlists --wishlists N [--price p]  week-one sales range from launch wishlists
//   design market mobile                               GameAnalytics 2025 retention/session quartiles
import { join } from 'node:path';
import { SKILL_DIR, EXIT, die, line, readJson, num, fmt, pct, Checks } from '../lib/util.mjs';

export async function run(opt) {
  const m = readJson(join(SKILL_DIR, 'data', 'market.json'));
  const checks = new Checks();
  line('SNAPSHOT', `${m.snapshot} — re-check before quoting; markets move yearly`);
  const sub = opt._[0];
  if (sub === 'wishlists') {
    const w = num(opt.wishlists);
    if (!(w > 0)) die(EXIT.ARGS, 'usage: design market wishlists --wishlists 20000 [--price 15]');
    const ratio = num(opt.price, 0) > 10 ? m.wishlists.median_week1_over_launch_wishlists_price_over_10usd : m.wishlists.median_week1_over_launch_wishlists_25k_plus;
    line('ESTIMATE', `median week-one sales ≈ ${fmt(w * ratio, 0)} (${ratio}× of ${fmt(w, 0)} launch wishlists); real games ${m.wishlists.spread}`);
    for (const e of m.wishlists.examples) line('EXAMPLE', `${e.game}: ${e.ratio ? e.ratio + '× — ' : ''}${e.note}`);
    if (w < 10000) checks.warn('wishlists', 'under ~10k launch wishlists most Steam games get little visibility; validate demand before scaling scope');
    return checks.finish('wishlists');
  }
  if (sub === 'mobile') {
    const b = m.mobile_benchmarks_gameanalytics_2025;
    for (const [k, v] of Object.entries(b)) line('BENCHMARK', `${k}: ${typeof v === 'string' ? v : Object.entries(v).map(([a, x]) => `${a} ${x}`).join(', ')}`);
    return checks.finish('mobile');
  }
  const s = m.steam;
  line('STEAM', `${fmt(s.releases_2025, 0)} releases in 2025; ${pct(s.share_reaching_1000_reviews_2025, 2)} reached 1,000 reviews (${s.revenue_at_1000_reviews}); ~${pct(s.hobbyist_first_games_share, 0)} are hobbyists' first games`);
  const gs = m.genres.filter((g) => !opt.genre || g.id.includes(String(opt.genre).toLowerCase()) || g.name.toLowerCase().includes(String(opt.genre).toLowerCase()));
  for (const g of gs) line('GENRE', `${g.name}: 2025 ${g.hit_2025 !== undefined ? pct(g.hit_2025, 2) : '—'}, 2024 ${g.hit_2024 !== undefined ? pct(g.hit_2024, 2) : '—'} reach 1,000 reviews${g.note ? ` — ${g.note}` : ''}`);
  if (opt.genre && !gs.length) checks.warn('genre', `no data for "${opt.genre}" — search howtomarketagame.com / GameDiscoverCo for current numbers`);
  for (const p of m.principles) line('PRINCIPLE', p);
  return checks.finish('market');
}
