/* 画面。データは鉄道路線図マップが公開しているものを、そのつど読む（ここには写しを置かない） */
import { network, route, along, plan, encode, save, gzip } from './blueprint.js';
const BASE = location.hostname === 'localhost' ? '/railway-map/data/' : 'https://moyukkuma.github.io/railway-map/data/';
const $ = i => document.getElementById(i), esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const get = async (f, o) => { const r = await fetch(BASE + f, o); if (!r.ok) throw new Error(f + ' ' + r.status); return r.json() };
const norm = s => s.normalize('NFKC').toLowerCase().replace(/[\s　]/g, '').replace(/[ヶヵケ]/g, 'が');
let lines = [], cur, made, seq = 0, bad = '';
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
    const v = i => +$(i).value, P = plan(c, along(c, cur.st), { up: v('up'), down: v('down'), minB: v('minB'), minT: v('minT'), platform: v('platform'), pass: $('pass').value, speed: $('speed').checked, hsr: cur.l.hsr });
    made = { P, file: `${cur.l.name}_${a.name}-${b.name}.save`.replace(/[^\p{L}\p{N} ._-]/gu, '_') };
    const e = P.edges, km = f => e.filter(f).reduce((s, x) => s + x.to - x.from, 0) / 1000, tot = P.length / 1000, lim = e.filter(x => x.limit), dbl = km(x => x.tracks > 1);
    const info = [`${tot.toFixed(1)}km`, `${P.nodes.length}駅`, dbl > tot * .99 ? '複線' : dbl ? `複線${dbl.toFixed(1)}km` : '単線', lim.length ? `最高速度あり ${km(x => x.limit).toFixed(1)}km` : '最高速度の登録なし'];
    const w = [...P.warn]; if (c.known < .5) w.push('トンネルや橋の登録がほとんどない線です。高さは、ほぼ地上のままになります');
    $('out').innerHTML = `<p class="sum">${info.join('・')}</p>${shape(P)}${profile(P)}<div class="key"><span><i style="background:var(--up)"></i>高架</span><span><i style="background:var(--dn)"></i>トンネル</span><span><i style="background:currentColor"></i>地上</span></div>${w.map(x => `<p class="warn">${esc(x)}。</p>`).join('')}<button class="go" type="button" id="dl">ファイルを作る</button>`;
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
$('out').onclick = async e => { if (e.target.id !== 'dl' || !made) return; const { P, file } = made, u = URL.createObjectURL(new Blob([await gzip(save(encode(P)))], { type: 'application/octet-stream' })), a = document.createElement('a'); a.href = u; a.download = file; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); e.target.textContent = 'ファイルを作りました（もう一度作る）' };
{ const h = new URLSearchParams(location.hash.slice(1)), l = h.get('line'); if (l) pick(l, h.get('from'), h.get('to')).catch(() => {}) }
