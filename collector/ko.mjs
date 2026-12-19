// 가젯·스타파워 한국어 이름·설명
// 게임 패치 파일(localization/kr.csv + csv_logic/cards.csv)에서 바로 뽑아 와.
// 출처: github.com/tailsjs/brawl-stars-assets (버전별 게임 에셋, Supercell 팬 콘텐츠 정책)
// 공식 API의 가젯·스타파워 id = 23000000 + cards.csv 데이터 줄 번호
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

const REPO = 'tailsjs/brawl-stars-assets';
const RAW = `https://raw.githubusercontent.com/${REPO}/HEAD/`;
const MAX_AGE = 7 * 864e5;

// 따옴표·줄바꿈이 들어간 CSV도 읽는 작은 파서
export function parseCSV(t) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; }
      else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      row.push(f); rows.push(row); row = []; f = '';
    } else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows;
}

// 게임 문구의 색 태그·숫자 자리 정리
export function clean(s, card) {
  if (!s) return '';
  return s
    .replace(/<VALUE(\d?)>/g, (m, n, off, str) => {
      const v = card[!n || n === '1' ? 'Value' : 'Value' + n]; if (v === undefined || v === '') return '<!x>';
      const num = Number(v); const sec = /^(<\/c>)?\s?초/.test(str.slice(off + m.length));
      const pct = /^(<\/c>)?\s?%/.test(str.slice(off + m.length));
      if (pct && num > 100) return '<!x>'; // 단위가 애매한 값은 숫자 대신 '일정 비율'
      return sec && num >= 100 ? String(+(num / 1000).toFixed(1)) : v; })
    .replace(/<c[0-9a-fA-F]*>|<\/c>/g, '')
    .replace(/<![^>]*>(?=\s?초)/g, '몇 ')
    .replace(/<![^>]*>(?=\s?%)\s?%/g, '일정 비율')
    .replace(/<![^>]*(damage|healing|health|hitpoint|shield)[^>]*>/gi, '일정량')
    .replace(/<![^>]*>(?=\s?(배|개|명|번|칸|타일))/g, '몇 ')
    .replace(/<![^>]*>/g, '일정')
    .replace(/일정량\s?의/g, '일정량의')
    .replace(/\s+/g, ' ').trim();
}

export function buildKo(krText, cardsText) {
  const kr = new Map();
  for (const r of parseCSV(krText).slice(2)) if (r[0]) kr.set(r[0], r[1] || '');
  const rows = parseCSV(cardsText); const h = rows[0]; const out = {};
  rows.slice(2).forEach((r, i) => {
    const card = Object.fromEntries(h.map((k, j) => [k, r[j] ?? '']));
    const mt = card.MetaType;
    if (mt !== '4' && mt !== '5') return; // 4 = 스타파워, 5 = 가젯
    const tid = card.TID; if (!tid || !kr.has(tid)) return;
    const dt = card.OverrideDescription && kr.has(card.OverrideDescription + '_DESC') ? card.OverrideDescription + '_DESC' : tid + '_DESC';
    out[23000000 + i] = [kr.get(tid), clean(kr.get(dt), card)];
  });
  return out;
}

async function latestVersion() {
  const u = `https://api.github.com/repos/${REPO}/contents/`, h = { 'User-Agent': 'banpik' };
  let r = process.env.GITHUB_TOKEN ? await fetch(u, { headers: { ...h, Authorization: 'Bearer ' + process.env.GITHUB_TOKEN } }) : null;
  if (!r || !r.ok) r = await fetch(u, { headers: h });
  if (!r.ok) throw new Error('버전 목록 ' + r.status);
  const v = (await r.json()).map(x => x.name).filter(n => /^\d+\.\d+$/.test(n));
  v.sort((a, b) => { const [a1, a2] = a.split('.').map(Number), [b1, b2] = b.split('.').map(Number); return a1 - b1 || a2 - b2; });
  return v.at(-1);
}

// store에 캐시해 두고 일주일마다 새로 받음. 실패하면 예전 캐시 사용
export async function koItems(store) {
  const fp = path.join(store, 'ko-items.json');
  let cache = null;
  if (existsSync(fp)) try { cache = JSON.parse(await readFile(fp, 'utf8')); } catch {}
  if (cache && Date.now() - cache.at < MAX_AGE) return cache.items;
  try {
    const v = await latestVersion();
    if (cache && cache.version === v) { cache.at = Date.now(); await writeFile(fp, JSON.stringify(cache)); return cache.items; }
    const get = async p => { const r = await fetch(RAW + v + '/' + p); if (!r.ok) throw new Error(p + ' ' + r.status); return r.text(); };
    const items = buildKo(await get('localization/kr.csv'), await get('csv_logic/cards.csv'));
    const n = Object.keys(items).length;
    if (n < 100) throw new Error('한국어 항목이 너무 적음 ' + n);
    await writeFile(fp, JSON.stringify({ at: Date.now(), version: v, items }));
    console.log(`가젯·스타파워 한국어: 게임 버전 ${v}, ${n}개`);
    return items;
  } catch (e) {
    console.log('한국어 문구 받기 실패:', e.message);
    return cache?.items || {};
  }
}
