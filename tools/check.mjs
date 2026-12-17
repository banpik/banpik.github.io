// BANPIK 엔진 검사: curated.json + meta.json으로 경쟁전 맵 전부에서 선픽·막픽·밴 추천을 뽑고 목표를 자동 검사해.
//   node tools/check.mjs            요약 + 검사 결과 (실패하면 종료 코드 1)
//   node tools/check.mjs --table    맵별 추천 표까지 출력
//   node tools/check.mjs --strict   meta.json이 없으면 실패로 처리 (기본은 건너뜀)
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { create } = require('../docs/engine.js');
const arg = new Set(process.argv.slice(2));
const D = JSON.parse(readFileSync('docs/curated.json', 'utf8'));
// 화면 코드 문법 검사: index.html 안의 스크립트가 깨지면 사이트가 통째로 안 뜨니까 먼저 확인
{
  const html = readFileSync('docs/index.html', 'utf8');
  const codes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  for (const c of codes) { try { new Function(c); } catch (e) { console.log('index.html 스크립트 문법 오류:', e.message); process.exit(1); } }
  if (!html.includes('<script src="engine.js"></script>')) { console.log('index.html이 engine.js를 불러오지 않아'); process.exit(1); }
  console.log(`index.html 스크립트 ${codes.length}개 문법 OK`);
}
if (!existsSync('docs/meta.json')) {
  console.log('docs/meta.json이 없어서 실전 통계 검사는 건너뛰어. (먼저 node collector/collect.mjs build)');
  const E0 = create(D, null); console.log('정리 데이터 모드 엔진 생성 OK, 브롤러', E0.B.length + '명');
  process.exit(arg.has('--strict') ? 1 : 0);
}
const MT = JSON.parse(readFileSync('docs/meta.json', 'utf8'));
const E = create(D, MT);
if (!E.MD.on) { console.log('실전 통계 모드가 꺼져 있어 (표본 부족).'); process.exit(arg.has('--strict') ? 1 : 0); }
const blank = (map, first = true, rank = 'high') => ({ map, first, rank, own: true, me: 0, ub: [null, null, null], eb: [null, null, null], up: [null, null, null], ep: [null, null, null], act: null });
const ko = b => b.ko;
const fails = [], notes = [];
const t0 = performance.now();
// 선픽 카운터 수: 그 맵에서 쓸 만한 상대 중 나를 4%p(로짓 0.16) 넘게 이기는 수
const nCounters = (b, mi) => E.countersOf ? E.countersOf(b, mi).length : (() => {
  const st = E.MD.S[mi], arr = E.B.map(o => [o, st[o.en].s]).sort((x, y) => y[1] - x[1]), cut = arr[Math.min(15, arr.length - 1)][1];
  return arr.filter(([o, v]) => o !== b && v >= cut && (E.MD.c(o, b) - E.MD.c(b, o)) / 2 > .16).length;
})();
const rows = [];
let edgarWorst = 99, badTop3 = 0, diveOk = 0, accLeak = 0;
E.MAPS.forEach((M, mi) => {
  // 1) 우리 선픽, 밴 없음
  let S = blank(mi); S.act = ['up', 0]; E.bind(S, { tag: '', b: {} });
  const first = E.recList ? E.recList('u', false) : E.B.map(b => ({ b, ...E.score(b, 'u', false) })).sort((x, y) => y.s - x.s);
  const top5 = first.slice(0, 5).map(x => x.b);
  const ei = first.findIndex(x => x.b.en === 'Edgar') + 1; if (ei) edgarWorst = Math.min(edgarWorst, ei);
  for (const b of top5.slice(0, 3)) { const n = nCounters(b, mi); if (n >= 5) { badTop3++; fails.push(`${M.ko || M.n}: 선픽 상위 3위에 ${b.ko}(카운터 ${n}명)`); } }
  // 2) 밴 (우리 밴, 선픽 팀)
  S = blank(mi); S.act = ['ub', 0]; E.bind(S);
  const bans = E.B.map(b => ({ b, ...E.banScore(b, null, true) })).sort((x, y) => y.s - x.s).slice(0, 3).map(x => x.b);
  // 3) 막픽: 상대가 이 맵에서 센 원거리(저격수·투척수) 3명을 골랐을 때
  const st = E.MD.S[mi];
  const ranged = E.B.filter(b => 'MR'.includes(b.c)).sort((x, y) => st[y.en].s - st[x.en].s).slice(0, 3);
  S = blank(mi, false); S.ep = ranged.map(b => b.en); S.up = [top5[0].en === ranged[0].en ? top5[1].en : top5[0].en, null, null];
  S.up[1] = E.B.filter(b => !S.ep.includes(b.en) && !S.up.includes(b.en) && b.c === 'C').sort((x, y) => st[y.en].s - st[x.en].s)[0].en;
  S.act = ['up', 2]; E.bind(S);
  const last = (E.recList ? E.recList('u', false) : E.B.filter(b => !E.used().has(b.en)).map(b => ({ b, ...E.score(b, 'u', false) })).sort((x, y) => y.s - x.s)).slice(0, 5).map(x => x.b);
  const dive = last.filter(b => b.c === 'A' || E.tg(b, 'AR') > 0 || b.c === 'T');
  if (dive.length) diveOk++; else notes.push(`${M.ko || M.n}: 막픽(상대 ${ranged.map(ko).join('·')}) 상위 5위에 파고드는 픽 없음`);
  // 4) 계정 연동: 파워 9짜리 브롤러가 내 픽 추천에 섞이면 안 됨
  const acc = { tag: 'TEST', b: {} };
  E.B.forEach((b, i) => acc.b[b.en] = { p: i % 3 === 0 ? 9 : 11, tr: 500 });
  S = blank(mi); S.act = ['up', 0]; E.bind(S, acc);
  if (E.recList) { const mine = E.recList('u', true).slice(0, 8); const leak = mine.filter(x => !E.usable(x.b.en)); if (leak.length) { accLeak++; fails.push(`${M.ko || M.n}: 파워 부족 ${leak.map(x => x.b.ko).join('·')}가 내 픽 추천에 들어감`); } }
  rows.push([E.MODE[M.m], M.ko || M.n, top5.map(ko).join(', '), bans.map(ko).join(', '), `vs ${ranged.map(ko).join('·')} → ${last.map(ko).join(', ')}`]);
});
const ms = performance.now() - t0;
if (edgarWorst <= 5) fails.push(`에드거가 어떤 맵에서 선픽 ${edgarWorst}위`);
if (arg.has('--table')) { console.log('| 모드 | 맵 | 선픽 1~5 | 밴 1~3 | 막픽(상대 원거리 3) 1~5 |\n|---|---|---|---|---|'); rows.forEach(r => console.log('| ' + r.join(' | ') + ' |')); }
console.log(`\n맵 ${E.MAPS.length}개 · 신화+ ${MT.battles.toLocaleString()}판 (${MT.from}~${MT.to})`);
console.log(`- 선픽 상위 3위 중 카운터 5명 이상: ${badTop3}개 (목표 0)`);
console.log(`- 에드거 최고 선픽 순위: ${edgarWorst === 99 ? '추천 목록 밖' : edgarWorst + '위'} (목표 6위 이하)`);
console.log(`- 막픽(상대 원거리 3명)에서 파고드는 픽이 5위 안에 있는 맵: ${diveOk}/${E.MAPS.length}`);
console.log(`- 계정 연동 파워 부족 브롤러 누출: ${E.recList ? accLeak + '개 맵' : '검사 불가(recList 없음)'}`);
console.log(`- 계산 시간: 맵 ${E.MAPS.length}개 × 4가지 상황 ${ms.toFixed(0)}ms (상황 1개 평균 ${(ms / E.MAPS.length / 4).toFixed(1)}ms)`);
// 백테스트: samples/ 원본 표본이 있으면 실제 승패 예측 로그 손실
const SD = process.env.STORE_DIR || 'store';
if (existsSync(SD + '/samples')) {
  let n = 0, ll = 0, ll0 = 0;
  const idx = Object.fromEntries(E.MAPS.map((M, i) => [M.m + '|' + M.n, i]));
  for (const f of readdirSync(SD + '/samples').filter(f => f.endsWith('.json')).sort().slice(-3)) {
    for (const [mk, a, b, w] of JSON.parse(readFileSync(SD + '/samples/' + f, 'utf8'))) {
      const mi = idx[mk]; if (mi == null) continue;
      const A = a.map(x => E.BYU[x]), Bt = b.map(x => E.BYU[x]); if (A.some(x => !x) || Bt.some(x => !x)) continue;
      const p = Math.min(.99, Math.max(.01, E.teamWP(A, Bt, mi))), y = w === 0 ? 1 : 0;
      ll -= y ? Math.log(p) : Math.log(1 - p); ll0 += Math.log(2); n++;
    }
  }
  if (n) console.log(`- 백테스트 ${n}판: 로그 손실 ${(ll / n).toFixed(4)} (동전 던지기 ${(ll0 / n).toFixed(4)})`);
}
if (notes.length) console.log('\n참고:\n  ' + notes.join('\n  '));
if (fails.length) { console.log('\n실패:\n  ' + fails.join('\n  ')); process.exit(1); }
console.log('\n모든 검사 통과');
