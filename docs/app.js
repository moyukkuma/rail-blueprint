/* 画面。データは鉄道路線図マップが公開しているものを、そのつど読む（ここには写しを置かない） */
import { network, route, along, plan, encode, readNet, clash, open, save, gzip } from './blueprint.js?2';
const BASE = location.hostname === 'localhost' ? '/railway-map/data/' : 'https://moyukkuma.github.io/railway-map/data/';
const $ = i => document.getElementById(i), esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const get = async (f, o) => { const r = await fetch(BASE + f, o); if (!r.ok) throw new Error(f + ' ' + r.status); return r.json() };
const norm = s => s.normalize('NFKC').toLowerCase().replace(/[\s　]/g, '').replace(/[ヶヵケ]/g, 'が');
let lines = [], cur, made, seq = 0, bad = '';
/* base：読み込んだセーブ。items：足す区間。now：そこまで足した線と駅 */
let base = null, items = [], now = null;
const ready = (async () => {
  const I = await get('index.json', { cache: 'no-cache' }), C = await get('cat.json?v=' + I.catv);
  C.forEach((c, i) => { const k = I.catalogs[i]; if (k.geo) for (const [id, name, status, color, shard, , hsr] of c) if (!name.includes('登録がない')) lines.push({ id, name, status, color, shard, hsr: !!hsr, key: k.key, v: k.v, geo: k.geo, n: norm(name) }) });
  $('cr').innerHTML = [...new Set(I.tilesets.filter(t => lines.some(l => l.key.endsWith('.' + t.id))).map(t => t.attribution))].join('、');
})(); ready.catch(() => { bad = '路線のデータを読み込めませんでした。電波のよい所で開き直してください。'; $('hits').innerHTML = `<p class="warn">${bad}</p>` });
const ST = { abolished: '廃止', planned: '計画', unbuilt: '未成線', construction: '建設中', freight: '貨物', suspended: '運休' };
async function find() {
  const q = norm($('q').value); if (!q) { $('hits').innerHTML = bad ? `<p class="warn">${bad}</p>` : ''; return } try { await ready } catch { return }
  if (q !== norm($('q').value)) return;
  const h = lines.filter(l => l.n.includes(q)).sort((a, b) => (a.n.replace(/^jr/, '') !== q) - (b.n.replace(/^jr/, '') !== q) || a.n.length - b.n.length).slice(0, 12);
  $('hits').innerHTML = h.map(l => `<button type="button" data-id="${esc(l.id)}"><i style="background:${esc(l.color)}"></i><span>${esc(l.name)}${ST[l.status] ? `（${ST[l.status]}）` : ''}</span></button>`).join('') || '<p>見つかりませんでした。</p>';
}
async function pick(id, from, to) {
  await ready; const l = lines.find(x => x.id === id); if (!l) { $('hits').innerHTML = '<p class="warn">この路線は、まだ使えません。</p>'; return }
  const me = ++seq; $('hits').innerHTML = ''; $('q').value = l.name; $('s2').hidden = false; $('name').textContent = l.name; $('out').innerHTML = '<p>読み込んでいます…</p>'; $('from').innerHTML = $('to').innerHTML = ''; cur = null;
  history.replaceState(null, '', '#line=' + encodeURIComponent(id));
  try {
    const [d, g] = await Promise.all([get(`detail/${l.key}.${l.shard}.json?v=${l.v}`), get(`geo/${l.key}.${l.shard}.json?v=${l.geo}`)]); if (me !== seq) return;
    if (g.v !== 1) { $('out').innerHTML = '<p class="warn">地図のデータの形が変わったため、このツールの更新が必要です。</p>'; return }
    const br = (d[id].branches || []).map(b => ({ t: b.title, s: b.stations.filter(s => s.ll) })).filter(b => b.s.length), st = br.flatMap(b => b.s);
    if (st.length < 2 || !g.lines[id]) { $('out').innerHTML = '<p class="warn">この路線には駅の登録が足りないため、使えません。</p>'; return }
    let n = 0; const op = br.map(b => `<optgroup label="${esc(b.t)}">${b.s.map(s => `<option value="${n++}">${esc(s.name)}</option>`).join('')}</optgroup>`).join(''); $('from').innerHTML = $('to').innerHTML = op;
    $('from').value = Math.max(0, st.findIndex(s => s.name === from)); const e = st.findIndex(s => s.name === to); $('to').value = e >= 0 ? e : Math.min(br[0].s.length - 1, 5);
    cur = { l, st, net: network(g.lines[id]) }; make();
  } catch (e) { console.error(e); if (me === seq) $('out').innerHTML = '<p class="warn">この路線のデータを読み込めませんでした。もう一度選んでください。</p>' }
}
function make() {
  if (!cur) return; made = null; const a = cur.st[$('from').value], b = cur.st[$('to').value], no = t => { $('out').innerHTML = `<p class="warn">${esc(t)}</p>` };
  if (a === b || a.name === b.name) return no('ちがう駅を選んでください。');
  try {
    const c = route(cur.net, a.ll, b.ll); if (!c) return no('この2つの駅は、線がつながっていません。別の駅を選んでください。');
    const v = i => +$(i).value, it = { c, stops: along(c, cur.st), opt: { up: v('up'), down: v('down'), minB: v('minB'), minT: v('minT'), platform: v('platform'), pass: $('pass').value, speed: $('speed').checked, hsr: cur.l.hsr }, name: cur.l.name }, P = plan(it.c, it.stops, it.opt, now?.info);
    made = it; const hit = clash(P, now?.info);
    const e = P.edges, km = f => e.filter(f).reduce((s, x) => s + x.to - x.from, 0) / 1000, tot = P.length / 1000, lim = e.filter(x => x.limit), dbl = km(x => x.tracks > 1);
    const info = [`${tot.toFixed(1)}km`, `${P.nodes.length}駅`, dbl > tot * .99 ? '複線' : dbl ? `複線${dbl.toFixed(1)}km` : '単線', lim.length ? `最高速度あり ${km(x => x.limit).toFixed(1)}km` : '最高速度の登録なし'];
    const w = [...P.warn]; if (hit.track) w.push(`今ある線路と交わる所が${hit.track}か所あります。建設の前に高さを確かめてください`); const jn = P.nodes.filter(n => n.old).map(n => `「${n.name}」`); if (c.known < .5) w.push('トンネルや橋の登録がほとんどない線です。高さは、ほぼ地上のままになります');
    $('out').innerHTML = `<p class="sum">${info.join('・')}</p>${shape(P)}${profile(P)}<div class="key"><span><i style="background:var(--up)"></i>高架</span><span><i style="background:var(--dn)"></i>トンネル</span><span><i style="background:currentColor"></i>地上</span></div>${jn.length ? `<p>今ある${esc(jn.join('と'))}から続けてつなぎます。</p>` : ''}${w.map(x => `<p class="warn">${esc(x)}。</p>`).join('')}<button class="go" type="button" id="add">この区間を足す</button>`;
  } catch (e) { if (!/[ぁ-ん]/.test(e.message)) console.error(e); no(/[ぁ-ん]/.test(e.message) ? e.message : 'この区間は変換できませんでした。別の区間を選んでください。') }
}
const COL = l => l > 0 ? 'var(--up)' : l < 0 ? 'var(--dn)' : 'currentColor';
function shape(P) {
  const p = P.edges.flatMap(e => e.line), X = p.map(q => q[0]), Y = p.map(q => q[1]), x0 = Math.min(...X), y1 = Math.max(...Y), w = Math.max(...X) - x0, h = y1 - Math.min(...Y), k = Math.min(600 / (w || 1), 300 / (h || 1)), ox = (640 - w * k) / 2, H = h * k + 40, f = q => `${(ox + (q[0] - x0) * k).toFixed(1)} ${(20 + (y1 - q[1]) * k).toFixed(1)}`;
  let g = ''; for (const e of P.edges) { let d = 0; const t = e.line.map((q, i) => { if (i) d += Math.hypot(q[0] - e.line[i - 1][0], q[1] - e.line[i - 1][1]); return d }), S = t.map(x => e.from + (e.to - e.from) * x / (d || 1)); let run = [e.line[0]], l = P.levels.at(S[0]); for (let i = 1; i < e.line.length; i++) { const m = P.levels.at((S[i] + S[i - 1]) / 2); if (m !== l) { g += `<path d="M${run.map(f).join('L')}" stroke="${COL(l)}"/>`; run = [e.line[i - 1]]; l = m } run.push(e.line[i]) } g += `<path d="M${run.map(f).join('L')}" stroke="${COL(l)}"/>` }
  return `<svg viewBox="0 0 640 ${H.toFixed(0)}" role="img" aria-label="できる線の形"><g fill="none" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">${g}</g>${P.nodes.map(n => { const [x, y] = f(n.p).split(' '); return `<circle cx="${x}" cy="${y}" r="4.5" fill="var(--card)" stroke="currentColor" stroke-width="2"/>` }).join('')}</svg>`;
}
function profile(P) {
  const L = P.levels, a = P.from, T = P.length, X = s => 20 + Math.max(0, Math.min(1, (s - a) / T)) * 600, Y = l => 50 - l * 16; let l = L.start, d = `M20 ${Y(l)}`; for (const r of L.ramps) d += `L${X(r[0]).toFixed(1)} ${Y(r[2])}L${X(r[1]).toFixed(1)} ${Y(r[3])}`, l = r[3]; d += `L620 ${Y(l)}`;
  const e = P.nodes, N = e.length - 1; return `<svg viewBox="0 0 640 104" role="img" aria-label="高さの変化"><path d="M20 50H620" stroke="var(--rule)" stroke-dasharray="3 4"/><path d="${d}" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"/>${e.map(n => `<circle cx="${X(n.s).toFixed(1)}" cy="${Y(n.level)}" r="4" fill="var(--card)" stroke="currentColor" stroke-width="2"/>`).join('')}<text x="20" y="100" style="font-size:18px">${esc(e[0].name)}</text><text x="620" y="100" text-anchor="end" style="font-size:18px">${esc(e[N].name)}</text></svg>`;
}
let qt; $('q').oninput = () => { clearTimeout(qt); qt = setTimeout(find, 150) };
$('q').onkeydown = e => { if (e.key === 'Enter') $('hits').querySelector('button')?.click() };
$('hits').onclick = e => { const b = e.target.closest('button'); if (b) pick(b.dataset.id) };
for (const i of ['from', 'to', 'up', 'down', 'minB', 'minT', 'platform', 'pass', 'speed']) $(i).onchange = make;
/* 足す区間を、上から順にたし直す（1つ消したときも、つながりを決め直す） */
function apply() {
  let net = base?.net || null, lost = []; const ok = [];
  for (const it of items) try { const P = plan(it.c, it.stops, it.opt, net && readNet(net)); net = encode([P], net); ok.push(Object.assign(it, { n: P.nodes, len: P.length })) } catch (e) { if (!/[ぁ-ん]/.test(e.message)) console.error(e); lost.push(it.name) }
  items = ok; now = net ? { net, info: readNet(net) } : null;
  $('s3').hidden = !items.length && !lost.length;
  $('list').innerHTML = items.map((it, i) => `<div class="item"><span>${esc(it.name)}<small>${esc(it.n[0].name)}〜${esc(it.n.at(-1).name)}・${(it.len / 1000).toFixed(1)}km・${it.n.length}駅</small></span><button type="button" data-del="${i}">外す</button></div>`).join('') + lost.map(n => `<p class="warn">${esc(n)}は、足せなくなったため外しました。</p>`).join('') + (items.length ? '<button class="go" type="button" id="dl">ファイルを作る</button>' : '');
  if (cur) make();
}
$('out').onclick = e => { if (e.target.id !== 'add' || !made) return; items.push(made); apply(); $('out').innerHTML = '<p>足しました。続けて別の区間も選べます。</p>'; $('s3').scrollIntoView({ behavior: 'smooth', block: 'nearest' }) };
$('list').onclick = async e => {
  const d = e.target.dataset.del; if (d != null) { items.splice(+d, 1); return apply() }
  if (e.target.id !== 'dl' || !now) return; const file = `${base ? base.file.replace(/\.[^.]*$/, '') + '_追加' : items.map(i => i.name).slice(0, 2).join('_')}.save`.replace(/[^\p{L}\p{N} ._-]/gu, '_');
  const u = URL.createObjectURL(new Blob([await gzip(save(now.net, base?.header))], { type: 'application/octet-stream' })), a = document.createElement('a'); a.href = u; a.download = file; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); e.target.textContent = 'ファイルを作りました（もう一度作る）';
};
$('load').onclick = () => $('file').click();
$('file').onchange = async () => {
  const f = $('file').files[0]; $('file').value = ''; if (!f) return;
  try { const o = await open(new Uint8Array(await f.arrayBuffer())); base = { ...o, file: f.name }; $('base').innerHTML = `<p class="sum">${esc(f.name)}</p><p>駅${o.info.st.length}・線路${o.info.edges.length}本を読み込みました。このセーブに足します。</p>${(o.header.level || 0) > 110 ? '<p class="warn">ゲームが新しくなっています。できたファイルを開いて、元の路線がそろっているか確かめてください。</p>' : ''}`; $('load').textContent = '別のセーブデータを選ぶ'; apply() }
  catch (e) { if (!/[ぁ-ん]/.test(e.message)) console.error(e); $('base').innerHTML = `<p class="warn">${esc(/[ぁ-ん]/.test(e.message) ? e.message : 'このセーブデータは読み込めませんでした。')}</p>` }
};
{ const h = new URLSearchParams(location.hash.slice(1)), l = h.get('line'); if (l) pick(l, h.get('from'), h.get('to')).catch(() => {}) }
