/* 画面。データは鉄道路線図マップが公開しているものを、そのつど読む（ここには写しを置かない） */
import { lonlat, network, route, along, whole, plans, encode, readNet, clash, open, save, gzip, faces, merge, alive, mark } from './blueprint.js?23';
const BASE = location.hostname === 'localhost' ? '/railway-map/data/' : 'https://moyukkuma.github.io/railway-map/data/';
const MAP = (location.hostname === 'localhost' ? '' : 'https://moyukkuma.github.io') + '/railway-map/';
/* 新しいゲームを左側通行で始める地域（列車が左を走る国） */
const LEFT = new Set('hokkaido tohoku kanto chubu kinki chugoku shikoku kyushu taiwan kr hk mo sz fj ln jl hl nm bj tj he js sh sd zj gd gx hi ha hb hn ah jx sx sn sc cq gz yn gs nx qh xj xz nw eng sct wls nir irl inn inc ine ini ins inw lk bd pk np th id my sg mm syd aue aun auw nz fr be it ch pt se sen za eg il ar uy'.split(' '));
const $ = i => document.getElementById(i), esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const get = async (f, o) => { const r = await fetch(BASE + f, o); if (!r.ok) throw new Error(f + ' ' + r.status); return r.json() };
const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFKC').toLowerCase().replace(/[\s　]/g, '').replace(/[ヶヵケ]/g, 'が');
let lines = [], cur, made, seq = 0, bad = '';
/* base：読み込んだセーブ。items：足す区間。now：そこまで足した線と駅 */
let base = null, items = [], now = null, mode = 'normal', link = {}, share = '', full = false, step = 0, live = false, last = null;
const ready = (async () => {
  const I = await get('index.json', { cache: 'no-cache' }), C = await get('cat.json?v=' + I.catv);
  C.forEach((c, i) => { const k = I.catalogs[i]; if (k.geo) for (const [id, name, status, color, shard, , hsr] of c) if (!name.includes('登録がない')) lines.push({ id, name, status, color, shard, hsr: !!hsr, region: k.region, key: k.key, v: k.v, geo: k.geo, n: norm(name) }) });
  get('names/lines.json?v=' + I.nmv).then(N => { const m = new Map(lines.map(l => [l.id, l])); C.forEach((c, i) => c.forEach((l, j) => { const x = m.get(l[0]); if (x) x.e = norm(N[i][j] || '') })); if ($('q').value && !cur) find() }).catch(() => {});
  $('cr').innerHTML = [...new Set(I.tilesets.filter(t => lines.some(l => l.key.endsWith('.' + t.id))).map(t => t.attribution))].join('、');
})(); ready.catch(() => { bad = '路線のデータを読み込めませんでした。電波のよい所で開き直してください。'; $('hits').innerHTML = `<p class="warn">${bad}</p>` });
const ST = { abolished: '廃止', planned: '計画', unbuilt: '未成線', construction: '建設中', freight: '貨物', suspended: '運休' };
async function find() {
  const q = norm($('q').value); if (!q) { $('hits').innerHTML = bad ? `<p class="warn">${bad}</p>` : ''; return } try { await ready } catch { return }
  if (q !== norm($('q').value)) return;
  const h = lines.filter(l => l.n.includes(q) || l.e?.includes(q)).sort((a, b) => (a.n.replace(/^jr/, '') !== q) - (b.n.replace(/^jr/, '') !== q) || a.n.length - b.n.length).slice(0, 12);
  $('hits').innerHTML = h.map(l => `<button type="button" data-id="${esc(l.id)}"><i style="background:${esc(l.color)}"></i><span>${esc(l.name)}${ST[l.status] ? `（${ST[l.status]}）` : ''}</span></button>`).join('') || '<p>見つかりませんでした。</p>';
}
async function pick(id, from, to, map) {
  await ready; const l = lines.find(x => x.id === id); if (!l) { $('hits').innerHTML = '<p class="warn">この路線は、まだ使えません。</p>'; return }
  if (!map) say({ type: 'line', id }); link = {}; share = ''; full = !(from && to); const me = ++seq; step = 0; $('hits').innerHTML = ''; $('q').value = l.name; $('s2').hidden = false; $('name').textContent = l.name; $('out').innerHTML = '<p>読み込んでいます…</p>'; $('from').innerHTML = $('to').innerHTML = ''; cur = null;
  history.replaceState(null, '', '#line=' + encodeURIComponent(id)); hint();
  try {
    const [d, g] = await Promise.all([get(`detail/${l.key}.${l.shard}.json?v=${l.v}`), get(`geo/${l.key}.${l.shard}.json?v=${l.geo}`)]); if (me !== seq) return;
    if (g.v !== 1) { $('out').innerHTML = '<p class="warn">地図のデータの形が変わったため、このツールの更新が必要です。</p>'; return }
    const br = (d[id].branches || []).map(b => ({ t: b.title, s: b.stations.filter(s => s.ll).map(s => b.sub ? { ...s, sub: 1 } : s) })).filter(b => b.s.length), st = faces(br.flatMap(b => b.s), g.y?.[id], l.name);
    if (st.length < 2 || !g.lines[id]) { $('out').innerHTML = '<p class="warn">この路線には駅の登録が足りないため、使えません。</p>'; return }
    let n = 0; const op = br.map(b => `<optgroup label="${esc(b.t)}">${b.s.map(s => `<option value="${n++}">${esc(s.name)}${s.status === 'abolished' && l.status !== 'abolished' ? '（廃止）' : ''}</option>`).join('')}</optgroup>`).join(''); $('from').innerHTML = $('to').innerHTML = op;
    $('from').value = Math.max(0, st.findIndex(s => s.name === from)); const e = st.findIndex(s => s.name === to); $('to').value = e >= 0 ? e : Math.min(br[0].s.length - 1, 5);
    const N = network(g.lines[id]), big = N.P.length > 400 || st.length > 300, live = alive(N), S = l.status === 'abolished' ? st : mark(N, st); cur = { l, st: S, net: N, live, big, cars: d[id].cars || 0 };
    /* 選べるものだけ出す。はじめは、支線は含む、廃止された区間は含まない（一部廃止の路線は含む）、廃止された駅は置かない */
    const mix = l.status !== 'abolished' && live.P.length; cur.has = { sub: S.some(s => s.sub) && S.some(s => !s.sub), dead: mix && live.P.length < N.P.length, old: mix && S.some(s => s.old) };
    for (const k of ['sub', 'dead', 'old']) $('l' + k).hidden = !cur.has[k]; $('sub').checked = true; $('dead').checked = l.status !== 'active'; $('old').checked = false; if (big) full = false; if (from && to || full) step = 2; hint(); make();
  } catch (e) { console.error(e); if (me === seq) $('out').innerHTML = '<p class="warn">この路線のデータを読み込めませんでした。もう一度選んでください。</p>' }
}
/* 区間（全線のときは何本か）を順に足す。net は足す前のデータ */
function build(it, net) {
  const own = net ? readNet(net).nodes.length : 0, parts = [], warn = [], ends = []; let share, error;
  for (const x of it.runs) try {
    const R = plans(x.c, x.stops, { ...it.opt, own, branch: x.branch }, net && readNet(net)); share ||= R.share; if (R.error) throw new Error(R.error);
    for (const P of R.parts) { parts.push(P); warn.push(...P.warn); for (const q of P.ends) { const l = q.list.filter(y => y.node < own); if (l.length && !q.list.some(y => y.key === q.on && y.node >= own) && !ends.some(y => y.name === q.name)) ends.push({ ...q, list: l }) } }
    net = encode(R.parts, net, { leftHand: LEFT.has(it.region) });
  } catch (e) { if (!/[ぁ-ん]/.test(e.message)) console.error(e); const m = /[ぁ-ん]/.test(e.message) ? e.message : 'この区間は変換できませんでした。別の区間を選んでください。'; if (it.runs.length < 2) error = m; else warn.push(`${x.stops[0].name}〜${x.stops[x.stops.length - 1].name}は作れませんでした（${m.replace(/。$/, '')}）`) }
  if (parts.length) net = merge(net, own) || net;
  if (!parts.length) error ||= '作れる区間がありませんでした。'; return { net, parts, warn: [...new Set(warn)], ends, share, error };
}
function make() {
  if (!cur) return; $('all').setAttribute('aria-pressed', full); made = null; draw(null); const a = cur.st[$('from').value], b = cur.st[$('to').value], all0 = cur.l.status === 'abolished' || !cur.live.P.length, no = t => { $('out').innerHTML = `<p class="warn">${esc(t)}</p>` };
  if (!full && (a === b || a.name === b.name)) return no('ちがう駅を選んでください。');
  try {
    const on = k => all0 || !!cur.has[k] && $(k).checked, wk = `${on('dead')}${on('old')}${$('sub').checked}`;
    $('lsub').hidden = !(cur.has.sub && full && cur.st.some(s => s.sub && (s.status !== 'abolished' || on('dead'))));
    if (full && cur.wk !== wk) { const keep = cur.has.sub && !$('sub').checked ? cur.st.filter(s => !s.sub) : cur.st; cur.whole = whole(cur.net, keep, on('dead'), on('old')); cur.wk = wk }
    /* 廃止された区間の駅を選んだときは、廃止された区間も通す */
    const W = full ? cur.whole : null; let c = null; if (!full) { if (cur.auto) { $('dead').checked = false; cur.auto = 0 } const far = s => s.status === 'abolished' && !s.old; if (!on('dead') && !far(a) && !far(b)) c = route(cur.live, a.ll, b.ll); if (!c) { c = route(cur.net, a.ll, b.ll); if (c && cur.has.dead && !on('dead')) { $('dead').checked = true; cur.auto = 1 } } }
    const put = s => s === a || s === b || s.status !== 'abolished' || (s.old ? on('old') : on('dead')); if (!full && !c) return no('この2つの駅は、線がつながっていません。別の駅を選んでください。');
    const v = i => +$(i).value, it = { runs: full ? W.runs : [{ c, stops: along(c, cur.st.filter(put)) }], full, opt: { up: v('up'), down: v('down'), minB: v('minB'), minT: v('minT'), platform: v('platform'), piece: v('piece'), lay: v('lay'), xo: $('xo').value, cars: cur.cars, blank: v('blank'), tracks: v('tracks'), quad: $('quad').value, pass: $('pass').value, link: { ...link }, share, line: cur.st, speed: $('speed').checked, hsr: cur.l.hsr }, name: cur.l.name, region: cur.l.region }, R = build(it, now?.net), S = R.share, V = R.parts, all = k => V.flatMap(p => p[k]);
    const pick = S ? `<label>${esc(S.from)}〜${esc(S.to)}の、もう線路がある区間<select data-share><option value="beside">横に別の線路を並べる</option><option value="use"${S.mode === 'use' ? ' selected' : ''}>今ある線路を使う</option></select></label>` : '';
    if (R.error) { $('out').innerHTML = pick + `<p class="warn">${esc(R.error)}</p>`; return }
    made = it; draw(V); const hit = { track: V.reduce((n, p) => n + clash(p, now?.info).track, 0) };
    const e = all('edges'), km = f => e.filter(f).reduce((s, x) => s + x.to - x.from, 0) / 1000, tot = V.reduce((n, p) => n + p.length, 0) / 1000, lim = e.filter(x => x.limit), one = km(x => x.tracks < 2), four = km(x => x.tracks > 2), dbl = Math.max(0, tot - one - four), kinds = [['単線', one], ['複線', dbl], ['複々線', four]].filter(x => x[1] > .05);
    const xn = V.reduce((n, p) => n + (p.xn || 0), 0), len = all('nodes').filter(n => !n.old).map(n => n.len / 20), lo = Math.min(...len), hi = Math.max(...len);
    const info = [`${tot.toFixed(1)}km`, `${all('nodes').length - joined(V)}駅`, kinds.length < 2 ? kinds[0]?.[0] || '複線' : kinds.map(x => `${x[0]}${x[1].toFixed(1)}km`).join('・'), lim.length ? `最高速度あり ${km(x => x.limit).toFixed(1)}km` : '最高速度の登録なし', ...(xn ? [`渡り線${xn}か所`] : []), ...(len.length ? [`ホーム${lo === hi ? hi : `${lo}〜${hi}`}両`] : [])];
    const w = [...R.warn]; if (W?.lost.length) w.push(`線路の向きや登録の都合で、入れられない駅があります（${W.lost.slice(0, 5).join('、')}${W.lost.length > 5 ? 'など' : ''}）`); if (hit.track) w.push(`今ある線路と同じ高さで交わる所（平面交差）が${hit.track}か所あります。列車が待つことがあるので、気になるときは高さを変えてください`);  const pl = Math.max(...it.runs.map(x => x.c.plan || 0)); if (pl) w.push(pl > 1 ? 'まだ造り方が決まっていない線です。高さと線路の数は推定です（「線路の数・高さ・駅の設定」の「計画線」で変えられます）' : '高さと線路の数は、計画で示されている形をもとにした概略です'); if (it.runs.every(x => x.c.known < .5)) w.push('トンネルや橋の登録がほとんどない線です。「線路の数・高さ・駅の設定」の「計画線」で、全体をトンネルや高架にできます');
    $('out').innerHTML = `<p class="sum">${info.join('・')}</p>${pick}${V.map(P => (live ? "" : shape(P)) + profile(P)).join("")}<div class="key"><span><i style="background:var(--up)"></i>高架</span><span><i style="background:var(--dn)"></i>トンネル</span><span><i style="background:currentColor"></i>地上</span></div>${R.ends.map(q => `<label>「${esc(q.name)}」のつなぎ方<select data-end="${esc(q.name)}"><option value="no">つなげない（別の駅を横に置く）</option>${q.list.map(x => `<option value="${esc(x.key)}"${x.key === q.on ? ' selected' : ''}>${x.branch ? `つなげる：${x.next ? esc(x.next) + 'から来る線路の' : ''}枝分かれ${x.name === q.name ? '' : `（${esc(x.name)}）`}` : `今ある「${esc(x.name)}」につなげる（${x.next ? esc(x.next) + '方面の' : ''}${x.hsr ? '高速鉄道' : '線路'}）`}</option>`).join('')}</select></label>`).join('')}${w.map(x => `<p class="warn">${esc(x)}。</p>`).join('')}<button class="go" type="button" id="add">この区間を足す</button>`;
  } catch (e) { if (!/[ぁ-ん]/.test(e.message)) console.error(e); no(/[ぁ-ん]/.test(e.message) ? e.message : 'この区間は変換できませんでした。別の区間を選んでください。') }
}
const COL = l => l > 0 ? 'var(--up)' : l < 0 ? 'var(--dn)' : 'currentColor';
/* 全線の中でつないだ駅は、2回数えない */
const joined = V => { const N = V.flatMap(p => p.nodes); return N.filter((n, i) => n.old && N.some((m, j) => j < i && m.name === n.old.name && Math.hypot(m.p[0] - n.p[0], m.p[1] - n.p[1]) < 1)).length };
function shape(P) {
  const p = P.edges.flatMap(e => e.line), X = p.map(q => q[0]), Y = p.map(q => q[1]), x0 = Math.min(...X), y1 = Math.max(...Y), w = Math.max(...X) - x0, h = y1 - Math.min(...Y), k = Math.min(600 / (w || 1), 300 / (h || 1)), ox = (640 - w * k) / 2, H = h * k + 40, f = q => `${(ox + (q[0] - x0) * k).toFixed(1)} ${(20 + (y1 - q[1]) * k).toFixed(1)}`;
  let g = ''; for (const e of P.edges) { let d = 0; const t = e.line.map((q, i) => { if (i) d += Math.hypot(q[0] - e.line[i - 1][0], q[1] - e.line[i - 1][1]); return d }), S = t.map(x => e.from + (e.to - e.from) * x / (d || 1)); let run = [e.line[0]], l = P.levels.at(S[0]); for (let i = 1; i < e.line.length; i++) { const m = P.levels.at((S[i] + S[i - 1]) / 2); if (m !== l) { g += `<path d="M${run.map(f).join('L')}" stroke="${COL(l)}"/>`; run = [e.line[i - 1]]; l = m } run.push(e.line[i]) } g += `<path d="M${run.map(f).join('L')}" stroke="${COL(l)}"/>` }
  return `<svg viewBox="0 0 640 ${H.toFixed(0)}" role="img" aria-label="できる線の形"><g fill="none" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">${g}</g>${P.nodes.map(n => { const [x, y] = f(n.p).split(' '); return `<circle cx="${x}" cy="${y}" r="4.5" fill="var(--card)" stroke="currentColor" stroke-width="2"/>` }).join('')}</svg>`;
}
function profile(P) {
  const L = P.levels, a = P.from, T = P.length, X = s => 20 + Math.max(0, Math.min(1, (s - a) / T)) * 600, Y = l => 50 - l * 16; let l = L.start, d = `M20 ${Y(l)}`; for (const r of L.ramps) d += `L${X(r[0]).toFixed(1)} ${Y(r[2])}L${X(r[1]).toFixed(1)} ${Y(r[3])}`, l = r[3]; d += `L620 ${Y(l)}`;
  const e = P.nodes, N = e.length - 1; return `<svg viewBox="0 0 640 104" role="img" aria-label="高さの変化"><path d="M20 50H620" stroke="var(--rule)" stroke-dasharray="3 4"/><path d="${d}" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"/>${e.map(n => `<circle cx="${X(n.s).toFixed(1)}" cy="${Y(n.level)}" r="4" fill="var(--card)" stroke="currentColor" stroke-width="2"/>`).join('')}<text x="20" y="100" style="font-size:18px">${esc(e[0].name)}</text><text x="620" y="100" text-anchor="end" style="font-size:18px">${esc(e[N].name)}</text></svg>`;
}
/* ---- 地図（鉄道路線図マップを「選ぶモード」で表示し、タッチした路線と駅を受け取る） ---- */
const say = m => { if (m.type === 'line') last = m; if (live) $('map').contentWindow.postMessage({ rail: 1, ...m }, new URL(MAP, location.href).origin) };
/* マウスで使うときは「タッチ」を「クリック」と書く */
const tap = t => matchMedia('(hover:hover) and (pointer:fine)').matches ? t.replace(/タッチ/g, 'クリック') : t;
const hint = () => $('hint').textContent = tap(!$('name').textContent ? '地図で路線をタッチするか、名前でさがしてください。' : ['はじめの駅を、地図でタッチしてください（下の一覧でも選べます）。', '終わりの駅をタッチしてください。', full ? '全線を選びました。一部だけにするときは、駅をタッチしてください。' : '駅をタッチすると、はじめから選び直せます。'][step]);
const LV = l => l > 0 ? '#2b7fd0' : l < 0 ? '#a2497e' : '#14211f';
function draw(V) {
  if (!live) return; const F = [], line = (c, p) => F.push({ type: 'Feature', properties: { c }, geometry: { type: 'LineString', coordinates: p.map(q => lonlat(q).map(v => +v.toFixed(6))) } });
  if (now) { now.fc ||= now.info.edges.map(e => e.p); for (const p of now.fc) line('#8a5a00', p) }
  for (const P of V || []) {
    for (const e of P.edges) { let d = 0; const t = e.line.map((q, i) => { if (i) d += Math.hypot(q[0] - e.line[i - 1][0], q[1] - e.line[i - 1][1]); return d }); let run = [e.line[0]], l = null; for (let i = 1; i < t.length; i++) { const m = P.levels.at(e.from + (e.to - e.from) * (t[i] + t[i - 1]) / 2 / (d || 1)); if (l != null && m !== l) { line(LV(l), run); run = [e.line[i - 1]] } l = m; run.push(e.line[i]) } line(LV(l), run) }
    for (const n of P.nodes) F.push({ type: 'Feature', properties: { c: LV(n.level) }, geometry: { type: 'Point', coordinates: lonlat(n.p) } });
  }
  say({ type: 'draw', data: { type: 'FeatureCollection', features: F } });
}
addEventListener('message', e => {
  if (e.source !== $('map').contentWindow || e.origin !== new URL(MAP, location.href).origin || !e.data?.rail) return; const m = e.data;
  if (m.type === 'ready') { live = true; if (last) say(last); if (cur) make(); else draw(null) }
  if (m.type === 'line') pick(m.id, null, null, true);
  if (m.type === 'clear') { seq++; cur = made = null; clear(); hint() }
  if (m.type === 'station' && cur) {
    let b = -1, bd = 1; cur.st.forEach((s, i) => { const d = Math.hypot(s.ll[0] - m.ll[0], s.ll[1] - m.ll[1]) + (s.name === m.name || s.label === m.name ? 0 : .003); if (d < bd) { bd = d; b = i } }); if (b < 0 || bd > .02) return;
    full = false; if (step !== 1) { $('from').value = b; $('all').setAttribute('aria-pressed', false); step = 1; made = null; draw(null); $('out').innerHTML = `<p>「${esc(cur.st[b].name)}」から。終わりの駅を選んでください。</p>` } else { $('to').value = b; step = 2; make() } hint();
  }
});
$('map').src = MAP + '?pick';
let qt; $('q').oninput = () => { clearTimeout(qt); qt = setTimeout(find, 150) };
$('q').onkeydown = e => { if (e.key === 'Enter') $('hits').querySelector('button')?.click() };
$('hits').onclick = e => { const b = e.target.closest('button'); if (b) pick(b.dataset.id) };
for (const i of ['from', 'to', 'sub', 'dead', 'old', 'up', 'down', 'minB', 'minT', 'platform', 'piece', 'lay', 'xo', 'pass', 'blank', 'tracks', 'quad', 'speed']) $(i).onchange = () => { if (i === 'dead' && cur) cur.auto = 0; if (i === 'from' || i === 'to') full = false; make() };
$('all').onclick = () => { if (!cur) return; full = !full; step = full ? 2 : 0; make(); hint() };
/* 保存する名前。自分で変えるまでは、路線の名前から付ける */
let fname = ''; const clean = t => t.replace(/\.save$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim(), auto = () => clean((base ? base.file.replace(/\.[^.]*$/, '') + '_追加' : [...new Set(items.map(i => i.name))].slice(0, 2).join('_')).replace(/[^\p{L}\p{N} ._-]/gu, '_'));
/* 選んでいた路線を外す。足した線は地図に残る */
const clear = () => { $('s2').hidden = true; $('name').textContent = ''; $('q').value = ''; $('hits').innerHTML = ''; $('out').innerHTML = ''; full = false; step = 0; draw(null); history.replaceState(null, '', location.pathname) };
/* 足す区間を、上から順にたし直す（1つ消したときも、つながりを決め直す） */
function apply() {
  let net = base?.net || null, lost = []; const ok = [];
  for (const it of items) try { const R = build(it, net); if (R.error) throw new Error(R.error); const V = R.parts; net = R.net; if (R.share) it.opt.share = R.share.mode; ok.push(Object.assign(it, { n: V.flatMap(p => p.nodes), size: V.flatMap(p => p.nodes).length - joined(V), len: V.reduce((n, p) => n + p.length, 0) })) } catch (e) { if (!/[ぁ-ん]/.test(e.message)) console.error(e); lost.push(it.name) }
  items = ok; now = net ? { net, info: readNet(net) } : null;
  $('s3').hidden = !items.length && !lost.length;
  $('list').innerHTML = items.map((it, i) => `<div class="item"><span>${esc(it.name)}<small>${it.full ? '全線' : `${esc(it.n[0].name)}〜${esc(it.n.at(-1).name)}`}・${(it.len / 1000).toFixed(1)}km・${it.size}駅</small></span><button type="button" data-del="${i}">外す</button></div>`).join('') + lost.map(n => `<p class="warn">${esc(n)}は、足せなくなったため外しました。</p>`).join('') + (items.length ? `<label>ゲームの種類<select id="mode"><option value="normal">ふつう（お金を使って建設）</option><option value="sandbox"${mode === 'sandbox' ? ' selected' : ''}>サンドボックス</option></select></label>` : '') + (items.length ? `<label>保存するファイルの名前<span class="fn"><input id="fname" type="text" value="${esc(fname || auto())}" autocomplete="off" spellcheck="false"><span>.save</span></span></label>` : '') + (items.length ? '<button class="go" type="button" id="dl">ファイルを作る</button>' : '');
  if (cur) make();
}
$('out').onclick = e => { if (e.target.id !== 'add' || !made) return; items.push(made); cur = made = null; seq++; apply(); clear(); say({ type: 'line', id: null }); $('hint').textContent = tap('足しました。続けて、地図で次の路線をタッチするか、名前でさがしてください。'); $('s3').scrollIntoView({ behavior: 'smooth', block: 'nearest' }) };
$('out').onchange = e => { const n = e.target.dataset.end; if (n) { link[n] = e.target.value; make() } else if ('share' in e.target.dataset) { share = e.target.value; make() } };
$('list').oninput = e => { if (e.target.id === 'fname') fname = clean(e.target.value) };
$('list').onchange = e => { if (e.target.id === 'mode') mode = e.target.value };
$('list').onclick = async e => {
  const d = e.target.dataset.del; if (d != null) { items.splice(+d, 1); return apply() }
  if (e.target.id !== 'dl' || !now) return; const file = (clean($('fname').value) || auto()) + '.save';
  const u = URL.createObjectURL(new Blob([await gzip(save(now.net, base?.header, mode))], { type: 'application/octet-stream' })), a = document.createElement('a'); a.href = u; a.download = file; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); e.target.textContent = 'ファイルを作りました（もう一度作る）';
};
$('load').onclick = () => $('file').click();
$('file').onchange = () => { const f = $('file').files[0]; $('file').value = ''; read(f) };
async function read(f) {
  if (!f) return;
  try { const o = await open(new Uint8Array(await f.arrayBuffer())); base = { ...o, file: f.name }; mode = o.header.mode === 'sandbox' ? 'sandbox' : 'normal'; $('base').innerHTML = `<p class="sum">${esc(f.name)}</p><p>駅${o.info.st.length}・線路${o.info.edges.length}本を読み込みました。このセーブに足します。</p>${(o.header.level || 0) > 118 ? '<p class="warn">ゲームが新しくなっています。できたファイルを開いて、元の路線がそろっているか確かめてください。</p>' : ''}`; $('load').textContent = '別のセーブデータを選ぶ'; apply() }
  catch (e) { if (!/[ぁ-ん]/.test(e.message)) console.error(e); $('base').innerHTML = `<p class="warn">${esc(/[ぁ-ん]/.test(e.message) ? e.message : 'このセーブデータは読み込めませんでした。')}</p>` }
}
/* ファイルを画面のどこに落としても読み込む。地図（iframe）の上でも受け取れるように、運んでいる間は地図を反応させない */
const hold = e => [...(e.dataTransfer?.types || [])].includes('Files'), drag = on => document.body.classList.toggle('drag', on); let dt;
const over = e => { if (!hold(e)) return; e.preventDefault(); drag(true); clearTimeout(dt); dt = setTimeout(() => drag(false), 400) };
for (const t of ['dragenter', 'dragover']) addEventListener(t, over);
addEventListener('drop', e => { if (!hold(e)) return; e.preventDefault(); clearTimeout(dt); drag(false); read(e.dataTransfer.files[0]) });
$('map').addEventListener('load', () => { try { const w = $('map').contentWindow; for (const t of ['dragenter', 'dragover']) w.addEventListener(t, over); w.addEventListener('drop', e => { e.preventDefault(); drag(false); read(e.dataTransfer.files[0]) }) } catch {} });
{ const h = new URLSearchParams(location.hash.slice(1)), l = h.get('line'); if (l) pick(l, h.get('from'), h.get('to')).catch(() => {}) }
