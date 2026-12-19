// BANPIK 밴픽 - 태그 조회 서버 (Cloudflare Workers)
// 사이트가 물어보면, 숨겨둔 API 키로 공식 API를 불러서 필요한 것만 골라서 돌려줘.
// API 키는 절대 사이트에 노출되지 않아.
//   /player/태그   이름·트로피·브롤러별 파워·가젯·스타파워·기어 (5분 캐시)
//   /battles/태그  최근 경쟁전 판(최대 25판 중 경쟁전만): 맵·결과·양 팀 브롤러·랭크 (2분 캐시)
//
// Cloudflare 대시보드 > 이 워커 > Settings > Variables and Secrets 에 넣을 것:
//   BS_API_KEY  (Secret)  developer.brawlstars.com 에서 만든 키
//   ALLOWED_ORIGIN (Text) 사이트 주소, 예: https://banpik.github.io   (비우면 모든 곳 허용)

const API = 'https://bsproxy.royaleapi.dev/v1';
const TAG_OK = /^[0289PYLQGRJCUV]{3,12}$/;
const RANKED = new Set(['soloRanked', 'teamRanked']);

export default {
  async fetch(req, env, ctx) {
    const origin = env.ALLOWED_ORIGIN || '*';
    const cors = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Vary': 'Origin',
    };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    const json = (o, status = 200, extra = {}) =>
      new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors, ...extra } });

    const url = new URL(req.url);
    const m = url.pathname.match(/^\/(player|battles)\/([^/]+)$/);
    if (!m) return json({ error: '주소는 /player/태그 또는 /battles/태그 형식이어야 해' }, 404);
    const kind = m[1];
    const tag = decodeURIComponent(m[2]).replace(/^#/, '').toUpperCase().replace(/O/g, '0');
    if (!TAG_OK.test(tag)) return json({ error: '태그 형식이 맞지 않아' }, 400);

    // 같은 요청은 잠깐 캐시해서 API 호출을 아껴
    const cache = caches.default;
    const ckey = new Request(`https://cache.bpl/${kind}/${tag}`);
    const hit = await cache.match(ckey);
    if (hit) return new Response(hit.body, { headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors, 'X-Cache': 'HIT' } });

    const path = kind === 'player' ? `/players/${encodeURIComponent('#' + tag)}` : `/players/${encodeURIComponent('#' + tag)}/battlelog`;
    const r = await fetch(API + path, { headers: { Authorization: 'Bearer ' + env.BS_API_KEY, Accept: 'application/json' } });
    if (r.status === 404) return json({ error: '그 태그의 플레이어를 찾지 못했어' }, 404);
    if (r.status === 403) return json({ error: '서버의 API 키가 거부됐어. 키에 등록한 IP를 확인해 줘' }, 502);
    if (!r.ok) return json({ error: '공식 API가 응답하지 않아. 잠시 뒤에 다시 해 줘' }, 502);
    const p = await r.json();

    let out, maxAge;
    if (kind === 'player') {
      out = {
        tag: p.tag, name: p.name, trophies: p.trophies, highestTrophies: p.highestTrophies,
        brawlers: (p.brawlers || []).map(b => ({ name: b.name, power: b.power, trophies: b.trophies, gadgets: (b.gadgets || []).map(x => x.name), starPowers: (b.starPowers || []).map(x => x.name), gears: (b.gears || []).map(x => x.name) })),
        at: new Date().toISOString(),
      };
      maxAge = 300;
    } else {
      const me = '#' + tag;
      const battles = [];
      for (const it of p.items || []) {
        const b = it.battle || {}, ev = it.event || {};
        if (!RANKED.has(b.type) || !Array.isArray(b.teams) || b.teams.length !== 2) continue;
        const teams = b.teams.map(t => t.map(x => ({ tag: x.tag, name: x.name, brawler: x.brawler?.name, rank: x.brawler?.trophies })));
        const mine = teams.findIndex(t => t.some(x => x.tag === me));
        if (mine < 0) continue;
        battles.push({ time: it.battleTime, mode: b.mode || ev.mode, map: ev.map, result: b.result, type: b.type, mine, teams, star: b.starPlayer?.tag === me });
      }
      out = { tag: me, battles, at: new Date().toISOString() };
      maxAge = 120;
    }
    const res = json(out, 200, { 'Cache-Control': `public, max-age=${maxAge}` });
    ctx.waitUntil(cache.put(ckey, res.clone()));
    return res;
  },
};
