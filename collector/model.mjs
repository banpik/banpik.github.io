// BANPIK 예측 모델: 판 하나하나(6명 + 맵 + 랭크 구간 + 결과)를 놓고 '어느 팀이 이기나'를 한꺼번에 학습하는 로지스틱 회귀.
// 브롤러별 승률을 따로따로 세면 같은 팀원·상대의 영향이 섞이지만, 여기선 6명을 동시에 보니까 그 효과가 분리돼.
//   z = Σ(우리 팀 브롤러 세기) − Σ(상대 팀 브롤러 세기) + Σ(우리 팀 시너지) − Σ(상대 팀 시너지) + Σ(우리 vs 상대 상성)
//   브롤러 세기 = 전체 + 랭크 구간 보정 + 모드 보정 + 맵 보정  (보정일수록 강하게 0 쪽으로 당겨서 표본 적은 맵·구간은 전체 값을 따름)
//   이길 확률 = 1 / (1 + e^-z)
// 검증: 가장 최근 날짜 판은 학습에서 빼 두고, 그 판들의 승패를 얼마나 맞히는지(정확도·로그 손실)를 잼.
export const BANDS = [['low', 1, 9], ['mid', 10, 12], ['myth', 13, 18], ['high', 19, 99]];
export const bandOf = t => (BANDS.find(([, a, z]) => t >= a && t <= z) || BANDS[0])[0];

// 정규화 세기(클수록 0 쪽으로 강하게 당김). 단위: '이만큼의 판이 있어야 1만큼 믿는다' 정도로 생각하면 돼
const LAM = { main: 30, band: 150, mode: 150, map: 300, syn: 400, ctr: 400 };

export function fit(recs, { iters = 250, lr = 0.05, log = () => {} } = {}) {
  const names = new Map(), maps = new Map(), modes = new Map(), bandIx = { low: 0, mid: 1, myth: 2, high: 3 };
  const id = (m, k) => { let v = m.get(k); if (v === undefined) m.set(k, v = m.size); return v; };
  const rows = recs.map(([tier, mk, A, B, w]) => [bandIx[bandOf(tier)], id(maps, mk), id(modes, mk.split('|')[0]), A.map(n => id(names, n)), B.map(n => id(names, n)), w === 0 ? 1 : 0]);
  const NB = names.size, NM = maps.size, ND = modes.size;
  // 파라미터 묶음: [이름, 크기, 정규화]
  const P = { main: new Float64Array(NB), band: new Float64Array(4 * NB), mode: new Float64Array(ND * NB), map: new Float64Array(NM * NB), syn: new Float64Array(NB * NB), ctr: new Float64Array(NB * NB) };
  const G = {}, M1 = {}, M2 = {};
  for (const k in P) { G[k] = new Float64Array(P[k].length); M1[k] = new Float64Array(P[k].length); M2[k] = new Float64Array(P[k].length); }
  const N = rows.length;
  const f = (r, a) => P.main[a] + P.band[r[0] * NB + a] + P.mode[r[2] * NB + a] + P.map[r[1] * NB + a];
  const sy = (a, b) => a < b ? P.syn[a * NB + b] : P.syn[b * NB + a];
  const ct = (a, b) => a < b ? P.ctr[a * NB + b] : -P.ctr[b * NB + a]; // a가 b를 상대로 얻는 이득 (반대칭)
  const zOf = r => {
    const [, , , A, B] = r; let z = 0;
    for (const a of A) z += f(r, a); for (const b of B) z -= f(r, b);
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) { if (A[i] !== A[j]) z += sy(A[i], A[j]); if (B[i] !== B[j]) z -= sy(B[i], B[j]); }
    for (const a of A) for (const b of B) if (a !== b) z += ct(a, b);
    return z;
  };
  for (let it = 1; it <= iters; it++) {
    for (const k in G) G[k].fill(0);
    let loss = 0;
    for (const r of rows) {
      const z = zOf(r), p = 1 / (1 + Math.exp(-z)), y = r[5], g = (p - y) / N;
      loss += -(y ? Math.log(p + 1e-12) : Math.log(1 - p + 1e-12));
      const [bd, mi, md, A, B] = r;
      for (const [T, s] of [[A, 1], [B, -1]]) for (const a of T) { const v = g * s; G.main[a] += v; G.band[bd * NB + a] += v; G.mode[md * NB + a] += v; G.map[mi * NB + a] += v; }
      for (const [T, s] of [[A, 1], [B, -1]]) for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) { const a = T[i], b = T[j]; if (a === b) continue; G.syn[a < b ? a * NB + b : b * NB + a] += g * s; }
      for (const a of A) for (const b of B) { if (a === b) continue; if (a < b) G.ctr[a * NB + b] += g; else G.ctr[b * NB + a] -= g; }
    }
    // 정규화 + Adam
    for (const k in P) {
      const p = P[k], gk = G[k], m1 = M1[k], m2 = M2[k], lam = LAM[k] / N;
      for (let i = 0; i < p.length; i++) {
        const gi = gk[i] + lam * p[i]; if (gi === 0 && p[i] === 0) continue;
        m1[i] = .9 * m1[i] + .1 * gi; m2[i] = .999 * m2[i] + .001 * gi * gi;
        p[i] -= lr * (m1[i] / (1 - .9 ** it)) / (Math.sqrt(m2[i] / (1 - .999 ** it)) + 1e-8);
      }
    }
    if (it % 50 === 0) log(`  학습 ${it}회: 평균 손실 ${(loss / N).toFixed(4)}`);
  }
  const predict = ([tier, mk, A, B]) => {
    const r = [bandIx[bandOf(tier)], maps.get(mk), modes.get(mk.split('|')[0]), A.map(n => names.get(n)), B.map(n => names.get(n))];
    if (r[3].some(x => x === undefined) || r[4].some(x => x === undefined)) return .5;
    if (r[1] === undefined) { r[1] = -1; } if (r[2] === undefined) r[2] = -1;
    const fz = (a) => P.main[a] + P.band[r[0] * NB + a] + (r[2] >= 0 ? P.mode[r[2] * NB + a] : 0) + (r[1] >= 0 ? P.map[r[1] * NB + a] : 0);
    let z = 0; for (const a of r[3]) z += fz(a); for (const b of r[4]) z -= fz(b);
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) { if (r[3][i] !== r[3][j]) z += sy(r[3][i], r[3][j]); if (r[4][i] !== r[4][j]) z -= sy(r[4][i], r[4][j]); }
    for (const a of r[3]) for (const b of r[4]) if (a !== b) z += ct(a, b);
    return 1 / (1 + Math.exp(-z));
  };
  // 사이트용으로 내보내기 (작은 값은 버려서 파일 크기 줄임)
  const nm = [...names.keys()], mk = [...maps.keys()], md = [...modes.keys()], r4 = x => Math.round(x * 1e4) / 1e4;
  const exp = () => {
    const out = { main: {}, band: { low: {}, mid: {}, myth: {}, high: {} }, mode: {}, map: {}, syn: [], ctr: [] };
    nm.forEach((n, a) => { out.main[n] = r4(P.main[a]); for (const [b, i] of Object.entries(bandIx)) { const v = P.band[i * NB + a]; if (Math.abs(v) >= .002) out.band[b][n] = r4(v); } });
    md.forEach((d, i) => { out.mode[d] = {}; nm.forEach((n, a) => { const v = P.mode[i * NB + a]; if (Math.abs(v) >= .002) out.mode[d][n] = r4(v); }); });
    mk.forEach((m, i) => { out.map[m] = {}; nm.forEach((n, a) => { const v = P.map[i * NB + a]; if (Math.abs(v) >= .003) out.map[m][n] = r4(v); }); });
    for (let a = 0; a < NB; a++) for (let b = a + 1; b < NB; b++) {
      const s = P.syn[a * NB + b], c = P.ctr[a * NB + b];
      if (Math.abs(s) >= .005) out.syn.push([nm[a], nm[b], r4(s)]);
      if (Math.abs(c) >= .005) out.ctr.push([nm[a], nm[b], r4(c)]);
    }
    return out;
  };
  return { predict, exp, n: N };
}

// 단순 기준 모델: 각 브롤러의 그 맵(없으면 전체) 승률만 로짓으로 더함 → 지금까지 사이트가 쓰던 방식과 비슷한 비교 대상
export function baseline(train) {
  const all = {}, mp = {};
  const add = (o, k, w) => { const v = o[k] || (o[k] = [0, 0]); v[0]++; v[1] += w; };
  for (const [, mk, A, B, w] of train) { for (const a of A) { add(all, a, w === 0 ? 1 : 0); add(mp, mk + '|' + a, w === 0 ? 1 : 0); } for (const b of B) { add(all, b, w === 1 ? 1 : 0); add(mp, mk + '|' + b, w === 1 ? 1 : 0); } }
  const lg = p => Math.log(p / (1 - p));
  const s = (mk, n) => { const g = all[n] || [0, 0], p0 = (g[1] + 50) / (g[0] + 100), m = mp[mk + '|' + n] || [0, 0]; return lg((m[1] + 90 * p0) / (m[0] + 90)); };
  return ([, mk, A, B]) => { let z = 0; for (const a of A) z += s(mk, a); for (const b of B) z -= s(mk, b); return 1 / (1 + Math.exp(-z * .7)); };
}

export function evaluate(pred, test) {
  let ll = 0, acc = 0, br = 0, conf = 0, confAcc = 0;
  // 예상 구간별 실제 결과: 유리하다고 본 팀의 예상 승률 vs 실제로 이긴 비율
  const BK = [[.5, .53], [.53, .56], [.56, .6], [.6, 1.01]], bk = BK.map(() => [0, 0, 0]);
  for (const r of test) {
    const p = Math.min(1 - 1e-6, Math.max(1e-6, pred(r))), y = r[4] === 0 ? 1 : 0;
    ll += -(y ? Math.log(p) : Math.log(1 - p)); br += (p - y) ** 2; if ((p >= .5) === !!y) acc++;
    if (Math.abs(p - .5) >= .1) { conf++; if ((p >= .5) === !!y) confAcc++; }
    const q = Math.max(p, 1 - p), win = (p >= .5) === !!y, i = BK.findIndex(([a, z]) => q >= a && q < z); if (i >= 0) { bk[i][0]++; bk[i][1] += q; bk[i][2] += win ? 1 : 0; }
  }
  const n = test.length || 1;
  const buckets = BK.map(([a, z], i) => ({ from: a, to: Math.min(z, 1), n: bk[i][0], pred: bk[i][0] ? +(bk[i][1] / bk[i][0] * 100).toFixed(1) : null, real: bk[i][0] ? +(bk[i][2] / bk[i][0] * 100).toFixed(1) : null }));
  return { buckets, n: test.length, logloss: +(ll / n).toFixed(4), acc: +(acc / n * 100).toFixed(1), brier: +(br / n).toFixed(4), confShare: +(conf / n * 100).toFixed(1), confAcc: conf ? +(confAcc / conf * 100).toFixed(1) : null };
}
