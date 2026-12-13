// BANPIK 밴픽 - 태그 조회 서버 (Cloudflare Workers)
// 사이트가 /player/태그 로 물어보면, 숨겨둔 API 키로 공식 API를 불러서
// 이름·트로피·브롤러별 파워만 골라서 돌려줘. API 키는 절대 사이트에 노출되지 않아.
//
// Cloudflare 대시보드 > 이 워커 > Settings > Variables and Secrets 에 넣을 것:
//   BS_API_KEY  (Secret)  developer.brawlstars.com 에서 만든 키
//   ALLOWED_ORIGIN (Text) 사이트 주소, 예: https://내아이디.github.io   (비우면 모든 곳 허용)

const API = 'https://bsproxy.royaleapi.dev/v1';
const TAG_OK = /^[0289PYLQGRJCUV]{3,12}$/;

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
    const m = url.pathname.match(/^\/player\/([^/]+)$/);
    if (!m) return json({ error: '주소는 /player/태그 형식이어야 해' }, 404);
    const tag = decodeURIComponent(m[1]).replace(/^#/, '').toUpperCase().replace(/O/g, '0');
    if (!TAG_OK.test(tag)) return json({ error: '태그 형식이 맞지 않아' }, 400);

    // 같은 태그는 5분 동안 캐시해서 API 호출을 아껴
    const cache = caches.default;
    const ckey = new Request('https://cache.bpl/player/' + tag);
    const hit = await cache.match(ckey);
    if (hit) return new Response(hit.body, { headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors, 'X-Cache': 'HIT' } });

    const r = await fetch(`${API}/players/${encodeURIComponent('#' + tag)}`, {
      headers: { Authorization: 'Bearer ' + env.BS_API_KEY, Accept: 'application/json' },
    });
    if (r.status === 404) return json({ error: '그 태그의 플레이어를 찾지 못했어' }, 404);
    if (r.status === 403) return json({ error: '서버의 API 키가 거부됐어. 키에 등록한 IP를 확인해 줘' }, 502);
    if (!r.ok) return json({ error: '공식 API가 응답하지 않아. 잠시 뒤에 다시 해 줘' }, 502);
    const p = await r.json();
    const out = {
      tag: p.tag, name: p.name, trophies: p.trophies, highestTrophies: p.highestTrophies,
      brawlers: (p.brawlers || []).map(b => ({ name: b.name, power: b.power, trophies: b.trophies, gadgets: (b.gadgets || []).map(x => x.name), starPowers: (b.starPowers || []).map(x => x.name), gears: (b.gears || []).map(x => x.name) })),
      at: new Date().toISOString(),
    };
    const res = json(out, 200, { 'Cache-Control': 'public, max-age=300' });
    ctx.waitUntil(cache.put(ckey, res.clone()));
    return res;
  },
};
