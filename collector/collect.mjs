// BANPIK 밴픽 - 경쟁전 통계 수집기
// Node 20 이상, 외부 패키지 없음.
//   node collector/collect.mjs collect   상위 랭커 경쟁전 전투를 모아 store/에 하루 단위로 누적
//   node collector/collect.mjs build     store/의 최근 14일(시즌 시작일 이후)을 합쳐 docs/meta.json 생성
// store/ 구조: days-hi/(6명 모두 신화 I 이상), days-top/(6명 모두 전설 I 이상, 빌드할 때 1.5배 무게),
//   days/(전체 랭크 판 수·맵 승률만), samples/(백테스트용 짧은 원본 표본, 하루 최대 3,000판)
import { readFile, writeFile, mkdir, readdir, unlink } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import path from 'node:path';
import { fit, baseline, evaluate } from './model.mjs';
import { koItems } from './ko.mjs';

const API = process.env.BS_API_BASE || 'https://bsproxy.royaleapi.dev/v1';
const KEY = process.env.BS_API_KEY || '';
const STORE = process.env.STORE_DIR || 'store';
const OUT = process.env.META_OUT || 'docs/meta.json';
const MAX_PLAYERS = +(process.env.MAX_PLAYERS || 8000);   // 한 번 돌 때 전투 기록을 볼 최대 인원
const CONCURRENCY = +(process.env.CONCURRENCY || 6);
const WINDOW_DAYS = +(process.env.WINDOW_DAYS || 14);    // 통계에 쓰는 기간
const SEEN_HOURS = 96;                                     // 같은 판 중복 제거 기억 시간
// 상위 랭커 출발점: 세계 + 주요 서버. 경쟁전 상위권 표본을 넓히려고 여러 나라를 섞음
const COUNTRIES = (process.env.COUNTRIES || 'global,KR,JP,US,BR,MX,ES,FR,DE,IT,TR,PL,ID,TH,VN,PH,CA,GB').split(',');
const RANKED_TYPES = new Set(['soloRanked', 'teamRanked']);
// 경쟁전 판에서는 brawler.trophies 자리에 랭크 번호가 들어옴 (1=브론즈 I … 13=신화 I … 19=마스터 I)
const HI_TIER = +(process.env.HI_TIER || 13);
const TOP_TIER = +(process.env.TOP_TIER || 16);   // 전설 I
// 사이트 '내 랭크 구간' 선택지와 같은 구간. 판의 6명 중 가장 낮은 랭크로 정함
const BANDS = [['low', 1, 9], ['mid', 10, 12], ['myth', 13, 18], ['high', 19, 99]];
const bandOf = t => (BANDS.find(([, a, z]) => t >= a && t <= z) || BANDS[0])[0];
const TOP_EXTRA = +(process.env.TOP_EXTRA || 0.5); // 전설 이상 판은 신화 판(1.0)에 0.5를 더해 1.5배
const SAMPLE_PER_DAY = +(process.env.SAMPLE_PER_DAY || 3000);
// 상대 조합 효과를 재려고 브롤러 역할(탱커 T, 어쌔신 A, 투척수 R, 저격수 M)을 사이트 정리 파일에서 읽음
let CLASS = {};
async function loadClass() {
  try {
    const c = JSON.parse(await readFile('docs/curated.json', 'utf8'));
    for (const r of String(c.brawlers).split('|')) { const f = r.split(','); CLASS[f[0].toUpperCase()] = f[2]; }
  } catch { CLASS = {}; }
}
const MODES = { gemGrab: 'gg', brawlBall: 'bb', knockout: 'ko', hotZone: 'hz', heist: 'he', bounty: 'bo' };

const sleep = ms => new Promise(r => setTimeout(r, ms));
const enc = t => encodeURIComponent('#' + t.replace(/^#/, '').toUpperCase());

async function api(p, tries = 4) {
  for (let i = 0; i < tries; i++) {
    const r = await fetch(API + p, { headers: { Authorization: 'Bearer ' + KEY, Accept: 'application/json' } });
    if (r.ok) return r.json();
    if (r.status === 404) return null;
    if (r.status === 403) throw new Error('API 키가 거부됐어(403). 키를 만들 때 등록한 IP와 프록시 IP가 같은지 확인해 줘.');
    if (r.status === 429 || r.status >= 500) { await sleep(1500 * (i + 1)); continue; }
    throw new Error(`API ${r.status} ${p}`);
  }
  return null;
}

async function readJSON(f, d) { try { return JSON.parse(await readFile(f, 'utf8')); } catch { return d; } }
async function writeJSON(f, o) { await mkdir(path.dirname(f), { recursive: true }); await writeFile(f, JSON.stringify(o)); }

// 'YYYYMMDDTHHMMSS.000Z' -> Date
const btime = s => new Date(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T${s.slice(9, 11)}:${s.slice(11, 13)}:${s.slice(13, 15)}Z`);
const day = d => d.toISOString().slice(0, 10);

function bump(o, k, win) { const v = o[k] || (o[k] = [0, 0]); v[0]++; if (win) v[1]++; }

async function collect() {
  if (!KEY) throw new Error('BS_API_KEY가 없어. GitHub 저장소 Settings > Secrets에 등록해 줘.');
  const seen = await readJSON(path.join(STORE, 'seen.json'), {});
  const now = Date.now();
  for (const k in seen) if (now - seen[k] > SEEN_HOURS * 3600e3) delete seen[k];

  // 1) 출발점: 나라별 상위 200명
  // 고랭크 줄(queue)과 저랭크 탐색 줄(xq). 저랭크 구간 통계도 내려고 전체 인원의 30%는 탐색 줄에서 씀
  const queue = [], xq = [], queued = new Set();
  const XMAX = Math.floor(MAX_PLAYERS * (+(process.env.EXPLORE_SHARE || 0.3)));
  let xqueued = 0, xdone = 0;
  const push = t => { t = t.replace(/^#/, '').toUpperCase(); if (!queued.has(t) && queued.size - xqueued < MAX_PLAYERS - XMAX) { queued.add(t); queue.push(t); } };
  const pushX = t => { t = t.replace(/^#/, '').toUpperCase(); if (!queued.has(t) && xqueued < XMAX) { queued.add(t); xq.push(t); xqueued++; } };
  for (const c of COUNTRIES) {
    const r = await api(`/rankings/${c}/players?limit=200`);
    (r?.items || []).forEach(p => push(p.tag));
  }
  console.log('출발 인원', queue.length);

  // 2) 전투 기록 읽기 (경쟁전 판에 같이 있던 사람도 줄에 추가해서 고랭크 표본을 넓힘)
  const days = {}, hdays = {}, tdays = {}, samples = {}, bdays = { low: {}, mid: {}, myth: {}, high: {} }, recs = {};
  let done = 0, ranked = 0, hi = 0, dup = 0;
  const tierHist = {};
  await loadClass();
  const empty = () => ({ battles: 0, maps: {}, all: {}, vs: {}, wt: {}, ec: {} });
  const getDay = (set, d) => set[d] || (set[d] = empty());

  let inflight = 0;
  async function worker() {
    while (queue.length || xq.length || inflight) {
      if (!queue.length && !xq.length) { await sleep(200); continue; }
      const useX = xq.length && (!queue.length || xdone < done * 0.3);
      const tag = useX ? xq.shift() : queue.shift();
      if (useX) xdone++;
      inflight++;
      const log = await api(`/players/${enc(tag)}/battlelog`).catch(e => { if (String(e).includes('403')) throw e; return null; });
      done++;
      for (const it of log?.items || []) {
        const b = it.battle, ev = it.event || {};
        // 트로피전 등 일반 판에서 만난 사람은 저랭크 탐색 줄로 (경쟁전 저랭크 표본을 찾으려고)
        if (b && !RANKED_TYPES.has(b.type) && Array.isArray(b.teams)) { for (const p of b.teams.flat()) if (p?.tag) pushX(p.tag); continue; }
        if (!b || !RANKED_TYPES.has(b.type) || !MODES[b.mode || ev.mode] || !Array.isArray(b.teams) || b.teams.length !== 2) continue;
        if (b.teams.some(t => t.length !== 3) || !(b.result === 'victory' || b.result === 'defeat')) continue;
        const tags = b.teams.flat().map(p => p.tag.replace('#', ''));
        const key = `${it.battleTime}|${ev.map}|${tags.slice().sort().join(',')}`;
        const tiers = b.teams.flat().map(p => +p.brawler?.trophies || 0);
        const tier = Math.min(...tiers);
        if (!seen[key]) tierHist[tier] = (tierHist[tier] || 0) + 1;
        if (tier >= HI_TIER - 1) b.teams.flat().forEach(p => push(p.tag)); // 다이아 III 이상 판 사람은 고랭크 줄로
        else b.teams.flat().forEach(p => pushX(p.tag)); // 그 아래 판 사람은 저랭크 탐색 줄로
        if (seen[key]) { dup++; continue; }
        seen[key] = btime(it.battleTime).getTime();
        const me = b.teams.findIndex(t => t.some(p => p.tag.replace('#', '') === tag));
        if (me < 0) continue;
        const winner = b.result === 'victory' ? me : 1 - me;
        const names = b.teams.map(t => t.map(p => p.brawler.name));
        const dk = day(btime(it.battleTime));
        const sets = [getDay(days, dk), getDay(bdays[bandOf(tier)], dk)];
        // 예측 모델 학습·검증용 판 기록: [최저 랭크, 모드|맵, 0팀, 1팀, 이긴 팀]
        (recs[dk] || (recs[dk] = [])).push([tier, `${MODES[b.mode || ev.mode]}|${ev.map}`, names[0].map(n => n.toUpperCase()), names[1].map(n => n.toUpperCase()), winner]);
        if (tier >= HI_TIER) {
          sets.push(getDay(hdays, dk)); hi++;
          if (tier >= TOP_TIER) sets.push(getDay(tdays, dk));
          // 백테스트용 원본 표본: [모드|맵, 팀A 3명, 팀B 3명, 이긴 팀 번호]
          const sm = samples[dk] || (samples[dk] = []);
          if (sm.length < SAMPLE_PER_DAY) sm.push([`${MODES[b.mode || ev.mode]}|${ev.map}`, names[0].map(n => n.toUpperCase()), names[1].map(n => n.toUpperCase()), winner]);
        }
        ranked++;
        const mk = `${MODES[b.mode || ev.mode]}|${ev.map}`;
        for (const D of sets) {
          D.battles++;
          const M = D.maps[mk] || (D.maps[mk] = { n: 0, b: {} });
          M.n++;
          for (let t = 0; t < 2; t++) {
            const win = t === winner, mine = names[t], opp = names[1 - t];
            for (const a of mine) {
              if (opp.includes(a)) continue; // 같은 브롤러끼리 붙은 판은 승률을 왜곡하니 제외
              bump(M.b, a, win); bump(D.all, a, win);
              for (const o of opp) if (o !== a) bump(D.vs, a + '|' + o, win);
              for (const m of mine) if (m !== a && a < m) bump(D.wt, a + '|' + m, win);
              // 상대 팀에 탱커/어쌔신/투척수/저격수가 몇 명이었을 때 이 브롤러가 얼마나 이겼나
              for (const X of 'TARM') bump(D.ec, a + '|' + X + opp.filter(o => CLASS[o] === X).length, win);
            }
          }
        }
      }
      inflight--;
      if (done % 250 === 0) console.log(`${done}명 확인, 경쟁전 ${ranked}판(신화 이상 ${hi}판), 중복 ${dup}판`);
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  // 3) 날짜별 파일에 더하기
  for (const [sub, set] of [['days', days], ['days-hi', hdays], ['days-top', tdays], ...Object.entries(bdays).map(([k, v]) => ['days-b/' + k, v])]) for (const [d, add] of Object.entries(set)) {
    const f = path.join(STORE, sub, d + '.json');
    const cur = await readJSON(f, empty()); cur.ec = cur.ec || {}; cur.vs = cur.vs || {}; cur.wt = cur.wt || {};
    cur.battles += add.battles;
    for (const [mk, m] of Object.entries(add.maps)) {
      const c = cur.maps[mk] || (cur.maps[mk] = { n: 0, b: {} });
      c.n += m.n;
      for (const [n, [g, w]] of Object.entries(m.b)) { const v = c.b[n] || (c.b[n] = [0, 0]); v[0] += g; v[1] += w; }
    }
    for (const k of ['all', 'vs', 'wt', 'ec']) for (const [n, [g, w]] of Object.entries(add[k] || {})) { const v = cur[k][n] || (cur[k][n] = [0, 0]); v[0] += g; v[1] += w; }
    // 전체 랭크 판은 사이트가 상성·시너지를 안 쓰니까 판 수·맵 승률만 남겨 용량 절약
    if (sub === 'days') { delete cur.vs; delete cur.wt; delete cur.ec; }
    await writeJSON(f, cur);
  }
  // 판 기록(날짜별 gzip). 최근 15일만 보관
  const rdir = path.join(STORE, 'rec');
  await mkdir(rdir, { recursive: true });
  for (const [d, arr] of Object.entries(recs)) {
    const f = path.join(rdir, d + '.jsonl.gz');
    const old = existsSync(f) ? gunzipSync(await readFile(f)).toString() : '';
    await writeFile(f, gzipSync(old + arr.map(r => JSON.stringify(r)).join('\n') + '\n'));
  }
  { const keepR = day(new Date(Date.now() - 15 * 864e5)); for (const f of await readdir(rdir)) if (f.slice(0, 10) < keepR) await unlink(path.join(rdir, f)); }
  for (const [d, add] of Object.entries(samples)) {
    const f = path.join(STORE, 'samples', d + '.json');
    const cur = await readJSON(f, []);
    await writeJSON(f, cur.concat(add.slice(0, Math.max(0, SAMPLE_PER_DAY - cur.length))));
  }
  // 표본은 최근 14일만 보관
  const sdir = path.join(STORE, 'samples'), keep = day(new Date(Date.now() - 14 * 864e5));
  if (existsSync(sdir)) for (const f of await readdir(sdir)) if (f.slice(0, 10) < keep) await unlink(path.join(sdir, f));
  await writeJSON(path.join(STORE, 'seen.json'), seen);
  const runs = await readJSON(path.join(STORE, 'runs.json'), []);
  runs.push({ at: new Date().toISOString(), players: done, ranked, hi, dup, tierHist });
  console.log('판별 최저 랭크 번호 분포:', JSON.stringify(tierHist));
  const tk = Object.keys(tierHist).map(Number);
  if (tk.length) console.log(`랭크 번호 확인: 최저 ${Math.min(...tk)}, 최고 ${Math.max(...tk)} (13=신화 I, 16=전설 I, 19=마스터 I 가정)`);
  await writeJSON(path.join(STORE, 'runs.json'), runs.slice(-60));
  console.log(`완료: ${done}명(저랭크 탐색 ${xdone}명), 새 경쟁전 ${ranked}판(신화 이상 ${hi}판), 중복 제거 ${dup}판`);
}

// 통계 시작일 = max(최근 14일, curated.json의 season.statsFrom). 시즌 시작·큰 밸런스 패치 날짜를 적으면 그 전 판은 안 섞임
let STATS_FROM = '';
async function loadStatsFrom() {
  try { const c = JSON.parse(await readFile('docs/curated.json', 'utf8')); STATS_FROM = /^\d{4}-\d{2}-\d{2}$/.test(c.season?.statsFrom || '') ? c.season.statsFrom : ''; } catch { STATS_FROM = ''; }
}
// 경쟁전 시즌은 매달 셋째 목요일에 바뀜 → 오늘 기준 현재 시즌 시작일을 자동으로 계산
function seasonStart(now = new Date()) {
  const third = (y, m) => { const d = new Date(Date.UTC(y, m, 1)); const off = (4 - d.getUTCDay() + 7) % 7; return new Date(Date.UTC(y, m, 1 + off + 14)); };
  let y = now.getUTCFullYear(), m = now.getUTCMonth(), t = third(y, m);
  if (t > now) { m--; if (m < 0) { m = 11; y--; } t = third(y, m); }
  return day(t);
}
const SEASON = process.env.SEASON_START || seasonStart();
// 새 시즌 판이 이만큼 쌓이면 지난 시즌 판은 완전히 뺌. 그 전엔 새 시즌 판이 적을수록 지난 시즌 판을 더 섞음(최대 70% 무게)
const SEASON_FULL = +(process.env.SEASON_FULL || 60000);
let SEASON_INFO = null;
async function aggDir(sub) {
  const dir = path.join(STORE, sub);
  const files = existsSync(dir) ? (await readdir(dir)).filter(f => f.endsWith('.json')).sort() : [];
  const win = day(new Date(Date.now() - WINDOW_DAYS * 864e5)), cutoff = STATS_FROM > win ? STATS_FROM : win;
  const recentCut = day(new Date(Date.now() - 4 * 864e5));
  const use = files.filter(f => f.slice(0, 10) >= cutoff);
  const agg = { battles: 0, maps: {}, all: {}, vs: {}, wt: {}, ec: {} }, recent = {};
  const data = [];
  for (const f of use) { const d = await readJSON(path.join(dir, f), null); if (d) data.push([f, d]); }
  const nNew = data.filter(([f]) => f.slice(0, 10) >= SEASON).reduce((a, [, d]) => a + d.battles, 0);
  const wOld = Math.max(0, 1 - nNew / SEASON_FULL) * 0.7;
  const info = { season: SEASON, newBattles: nNew, oldWeight: +wOld.toFixed(3) };
  for (const [f, d0] of data) {
    const k = f.slice(0, 10) >= SEASON ? 1 : wOld; if (!k) continue;
    const d = k === 1 ? d0 : scaleDay(d0, k);
    agg.battles += d.battles;
    for (const [mk, m] of Object.entries(d.maps)) {
      const c = agg.maps[mk] || (agg.maps[mk] = { n: 0, b: {} }); c.n += m.n;
      if (f.slice(0, 10) >= recentCut) recent[mk] = (recent[mk] || 0) + m.n;
      for (const [n, [g, w]] of Object.entries(m.b)) { const v = c.b[n] || (c.b[n] = [0, 0]); v[0] += g; v[1] += w; }
    }
    for (const k of ['all', 'vs', 'wt', 'ec']) for (const [n, [g, w]] of Object.entries(d[k] || {})) { const v = agg[k][n] || (agg[k][n] = [0, 0]); v[0] += g; v[1] += w; }
  }
  return { agg, recent, use: use.filter(f => f.slice(0, 10) >= SEASON || wOld > 0), info };
}
function scaleDay(d, k) {
  const sc = o => { const r = {}; for (const [n, [g, w]] of Object.entries(o || {})) { const G = Math.round(g * k); if (G) r[n] = [G, Math.round(w * k)]; } return r; };
  const maps = {}; for (const [mk, m] of Object.entries(d.maps || {})) maps[mk] = { n: Math.round(m.n * k), b: sc(m.b) };
  return { battles: Math.round(d.battles * k), maps, all: sc(d.all), vs: sc(d.vs), wt: sc(d.wt), ec: sc(d.ec) };
}

// 전설 이상 판을 한 번 더(×TOP_EXTRA) 더해서 고랭크 판에 1.5배 무게. 판 수는 정수로 반올림
function addWeighted(agg, extra, k) {
  const add = (o, n, g, w) => { const v = o[n] || (o[n] = [0, 0]); v[0] += g * k; v[1] += w * k; };
  for (const [mk, m] of Object.entries(extra.maps)) { const c = agg.maps[mk] || (agg.maps[mk] = { n: 0, b: {} }); for (const [n, [g, w]] of Object.entries(m.b)) add(c.b, n, g, w); }
  for (const key of ['all', 'vs', 'wt', 'ec']) for (const [n, [g, w]] of Object.entries(extra[key] || {})) add(agg[key], n, g, w);
  const rnd = o => { for (const v of Object.values(o)) { v[0] = Math.round(v[0]); v[1] = Math.round(v[1]); } };
  for (const m of Object.values(agg.maps)) rnd(m.b);
  for (const key of ['all', 'vs', 'wt', 'ec']) rnd(agg[key]);
}
// 판 기록으로 예측 모델 학습 + 최근 하루 판으로 검증
async function fitModel() {
  const rdir = path.join(STORE, 'rec');
  if (!existsSync(rdir)) { console.log('예측 모델: 판 기록이 아직 없어'); return null; }
  const win = day(new Date(Date.now() - WINDOW_DAYS * 864e5)), cutoff = STATS_FROM > win ? STATS_FROM : win;
  const files = (await readdir(rdir)).filter(f => f.endsWith('.jsonl.gz') && f.slice(0, 10) >= cutoff).sort();
  const byDay = [];
  for (const f of files) byDay.push([f.slice(0, 10), gunzipSync(await readFile(path.join(rdir, f))).toString().split('\n').filter(Boolean).map(l => JSON.parse(l))]);
  const all = byDay.flatMap(([, r]) => r);
  if (all.length < +(process.env.MODEL_MIN || 8000)) { console.log(`예측 모델: 판 기록 ${all.length}개라 아직 학습 안 함`); return null; }
  // 검증: 가장 최근 날짜(판이 1,500개 넘는 날)는 학습에서 빼고 맞히기 시험
  let k = byDay.length - 1; while (k > 0 && byDay[k][1].length < 1500) k--;
  const test = k > 0 ? byDay[k][1] : [], train = byDay.filter((_, i) => i !== k).flatMap(([, r]) => r);
  const t0 = Date.now();
  let ev = null;
  if (test.length && train.length >= 5000) {
    const m = fit(train, { log: s => console.log(s) });
    const bandEval = {};
    for (const bd of ['low', 'mid', 'myth', 'high']) { const tt = test.filter(r => bandOfTier(r[0]) === bd); if (tt.length >= 300) bandEval[bd] = evaluate(m.predict, tt); }
    ev = { testDay: byDay[k][0], trainN: train.length, model: evaluate(m.predict, test), baseline: evaluate(baseline(train), test), coin: evaluate(() => .5, test), bands: bandEval };
    console.log('예측 모델 검증:', JSON.stringify(ev));
  }
  const final = fit(all, {});
  console.log(`예측 모델: ${all.length}판으로 학습 (${((Date.now() - t0) / 1000).toFixed(1)}초)`);
  const bandN = {}; for (const r of all) { const b = bandOfTier(r[0]); bandN[b] = (bandN[b] || 0) + 1; }
  return { pub: { trainN: all.length, bandN, eval: ev, params: final.exp() } };
}
const bandOfTier = t => bandOf(t);

async function build() {
  await loadStatsFrom();
  // 신화 이상 판이 충분히 모이면 그것만 쓰고, 모자라면 전체 경쟁전 판으로 임시 대체
  const HI_MIN = +(process.env.HI_MIN || 1500);
  const hiSet = await aggDir('days-hi'), allSet = await aggDir('days'), topSet = await aggDir('days-top');
  const basis = hiSet.agg.battles >= HI_MIN ? 'mythic' : 'all';
  const { agg, recent, use } = basis === 'mythic' ? hiSet : allSet;
  if (basis === 'mythic' && topSet.agg.battles) addWeighted(agg, topSet.agg, TOP_EXTRA);
  // 브롤러별 가젯·스타파워 목록(이름·설명): 상황별 세팅 추천에 씀. Brawlify 공개 데이터, 키 필요 없음
  try {
    const r = await fetch('https://api.brawlapi.com/v1/brawlers');
    if (r.ok) {
      const items = {};
      for (const b of (await r.json()).list || []) {
        const pick = a => (a || []).map(x => [x.id, x.name, String(x.description || '').replace(/\s+/g, ' ').trim()]);
        items[String(b.name).toUpperCase()] = { g: pick(b.gadgets), s: pick(b.starPowers), img: b.imageUrl2 || b.imageUrl || null, id: b.id };
      }
      // 한국 트로피 랭킹 TOP 50 (공식 API)
      if (KEY) try {
        const rk = await api('/rankings/kr/players?limit=50');
        const list = (rk?.items || []).map(p => [p.rank, p.name, p.trophies, p.club?.name || '', p.icon?.id || 0]);
        if (list.length) { await writeFile(path.join(path.dirname(OUT), 'rank.json'), JSON.stringify({ at: Date.now(), kr: list })); console.log('한국 랭킹:', list.length + '명'); }
      } catch (e) { console.log('랭킹 실패:', e.message); }
      // Brawlify에 아직 없는 새 브롤러는 공식 API 목록(id)으로 초상화 주소를 채워
      if (KEY) try {
        const off = await api('/brawlers');
        for (const b of off?.items || []) {
          const k = String(b.name).toUpperCase();
          if (items[k]) continue;
          const nm = a => (a || []).map(x => [x.id, x.name, '']);
          items[k] = { g: nm(b.gadgets), s: nm(b.starPowers), img: `https://cdn.brawlify.com/brawlers/borderless/${b.id}.png`, id: b.id };
          console.log('공식 목록으로 채운 브롤러:', k, b.id);
        }
      } catch (e) { console.log('공식 브롤러 목록 실패:', e.message); }
      // 가젯·스타파워에 한국어 이름·설명 붙이기 → [id, 영어 이름, 영어 설명, 한국어 이름, 한국어 설명]
      { const ko = await koItems(STORE); let n = 0, miss = [];
        for (const [k, v] of Object.entries(items)) for (const arr of [v.g, v.s]) for (const x of arr) { const t = ko[x[0]]; if (t) { x[3] = t[0]; x[4] = t[1]; n++; } else miss.push(k + ':' + x[1]); }
        console.log('한국어 붙인 가젯·스타파워:', n + '개' + (miss.length ? ', 영어로 남은 것 ' + miss.length + '개: ' + miss.slice(0, 12).join(', ') : '')); }
      await writeFile(path.join(path.dirname(OUT), 'items.json'), JSON.stringify(items));
      console.log('가젯·스타파워 목록:', Object.keys(items).length + '명');
    }
  } catch (e) { console.log('가젯·스타파워 목록을 못 받았어:', e.message); }
  // 실제 맵 이미지: Brawlify가 공개한 맵 데이터(키 필요 없음)에서 이름으로 찾아 붙임
  const img = {};
  try {
    const r = await fetch('https://api.brawlapi.com/v1/maps');
    const MN = { gg: 'gem grab', bb: 'brawl ball', ko: 'knockout', hz: 'hot zone', he: 'heist', bo: 'bounty' };
    if (r.ok) for (const m of (await r.json()).list || []) {
      if (!m.imageUrl) continue;
      const gm = String(m.gameMode?.name || '').toLowerCase();
      for (const code in MN) if (gm === MN[code]) img[code + '|' + m.name] = m.imageUrl; // 모드까지 맞는 것 우선
      if (!img[m.name] || !m.disabled) img[m.name] = img[m.name] && m.disabled ? img[m.name] : m.imageUrl;
    }
    console.log('맵 이미지 목록:', r.status, Object.keys(img).length + '개');
  } catch (e) { console.log('맵 이미지 목록을 못 받았어:', e.message); }
  const runs = await readJSON(path.join(STORE, 'runs.json'), []);
  const mkMeta = (agg, recent, use, extra) => ({
    generated: new Date().toISOString(),
    windowDays: WINDOW_DAYS, statsFrom: STATS_FROM || null, topBattles: topSet.agg.battles, topWeight: 1 + TOP_EXTRA,
    from: use[0]?.slice(0, 10) || null, to: use.at(-1)?.slice(0, 10) || null,
    battles: agg.battles,
    basis, hiBattles: hiSet.agg.battles, hiMin: HI_MIN, allBattles: allSet.agg.battles,
    playersLastRun: runs.at(-1)?.players || 0,
    ...extra,
    season: hiSet.info,
    trend,
    maps: Object.entries(agg.maps).map(([mk, m]) => { const [mode, map] = mk.split('|'); return { map, mode, img: img[mode + '|' + map] || img[map] || null, battles: m.n, recent: recent[mk] || 0, b: Object.entries(m.b).map(([n, [g, w]]) => [n, g, w]) }; }),
    all: Object.entries(agg.all).map(([n, [g, w]]) => [n, g, w]),
    // 표본이 너무 적은 상성·시너지는 버려서 파일 크기와 노이즈를 줄임
    vs: Object.entries(agg.vs).filter(([, [g]]) => g >= 15).map(([k, [g, w]]) => [...k.split('|'), g, w]),
    wt: Object.entries(agg.wt).filter(([, [g]]) => g >= 15).map(([k, [g, w]]) => [...k.split('|'), g, w]),
    ec: Object.entries(agg.ec).filter(([, [g]]) => g >= 10).map(([k, [g, w]]) => [...k.split('|'), g, w]),
  });
  // 최근 2일 vs 전체 기간: '오늘의 브롤러'(요즘 뜨는 브롤러)용. 신화 이상 판 기준
  const trend = [];
  { const dir = path.join(STORE, 'days-hi'); const fsAll = existsSync(dir) ? (await readdir(dir)).filter(f => f.endsWith('.json')).sort().slice(-WINDOW_DAYS) : [];
    const t2 = {}, tA = {}; const last2 = new Set(fsAll.slice(-2));
    for (const f of fsAll) { const d = await readJSON(path.join(dir, f), null); if (!d) continue; for (const [n, [g, w]] of Object.entries(d.all || {})) { for (const o of last2.has(f) ? [t2, tA] : [tA]) { const v = o[n] || (o[n] = [0, 0]); v[0] += g; v[1] += w; } } }
    // [이름, 최근 이틀 판, 승, 2주 판, 승] — 같은(신화 이상) 판끼리 비교
    for (const [n, [g, w]] of Object.entries(t2)) if (g >= 100) trend.push([n, g, w, ...(tA[n] || [0, 0])]); }
  const model = await fitModel();
  const meta = mkMeta(agg, recent, use, { model: model?.pub || null });
  await writeJSON(OUT, meta);
  // ===== 랭크 구간별 통계 파일 (meta-low/mid/myth/high.json) =====
  // 구간 자기 판만 쓰는 게 원칙. 판이 BAND_MIN보다 적으면 바로 옆 구간 판을 모자란 만큼만 섞고, 그래도 너무 적으면 파일을 안 만듦(사이트가 기본 통계를 씀)
  const BAND_MIN = +(process.env.BAND_MIN || 4000);
  const bs = {}; for (const k of ['low', 'mid', 'myth', 'high']) bs[k] = await aggDir('days-b/' + k);
  const nb = { low: [bs.mid], mid: [bs.low, bs.myth], myth: [hiSet], high: [topSet] };
  for (const k of ['low', 'mid', 'myth', 'high']) {
    // 신화~전설은 14일치가 쌓인 '신화 이상' 통계를 그대로 씀(이미 이 구간 판이 대부분). 마스터 이상은 자기 판이 적으면 전설 이상 통계로
    if (k === 'myth' || (k === 'high' && bs.high.agg.battles < BAND_MIN && topSet.agg.battles >= BAND_MIN)) {
      const src = k === 'myth' ? hiSet : topSet;
      await writeJSON(path.join(path.dirname(OUT), `meta-${k}.json`), mkMeta(src.agg, src.recent, src.use, { band: k, bandOwn: bs[k].agg.battles, bandMix: [], bandSrc: k === 'myth' ? 'mythic+' : 'legend+', basis: 'mythic', model: model?.pub || null }));
      console.log(`meta-${k}.json: ${k === 'myth' ? '신화 이상' : '전설 이상'} 통계 ${src.agg.battles}판 사용`); continue;
    }
    const own = bs[k], a = own.agg, info = { band: k, bandOwn: a.battles, bandMix: [] };
    for (const nbs of nb[k]) {
      if (a.battles >= BAND_MIN || !nbs.agg.battles) continue;
      const w = Math.min(1, (BAND_MIN - a.battles) / nbs.agg.battles);
      addWeighted(a, nbs.agg, w); a.battles += Math.round(nbs.agg.battles * w); info.bandMix.push(+w.toFixed(3));
    }
    if (a.battles < 1500) { console.log(`meta-${k}.json: 판 ${a.battles}개라 아직 안 만듦`); continue; }
    const use2 = own.use.length ? own.use : (nb[k][0].use || []);
    await writeJSON(path.join(path.dirname(OUT), `meta-${k}.json`), mkMeta(a, Object.keys(own.recent).length ? own.recent : nb[k][0].recent, use2, { ...info, basis: 'mythic', model: model?.pub || null }));
    console.log(`meta-${k}.json: 자기 구간 ${info.bandOwn}판${info.bandMix.length ? ' + 옆 구간 섞음 ' + info.bandMix.join(',') : ''}`);
  }
  console.log(`meta.json [${basis}] 전설 이상 ${topSet.agg.battles}판(×${1 + TOP_EXTRA}) / 신화 이상 ${hiSet.agg.battles}판 / 전체 ${allSet.agg.battles}판, 사용 ${meta.battles}판 (${meta.from} ~ ${meta.to}), 맵 ${meta.maps.length}개`);
}

const cmd = process.argv[2] || 'build';
(cmd === 'collect' ? collect() : build()).catch(e => { console.error(e.message || e); process.exit(1); });
