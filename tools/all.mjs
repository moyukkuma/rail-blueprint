/* 日本の全路線をまとめて変換してみる：node tools/all.mjs <railway-map/docs/data> <出力フォルダー> [何本おき] */
import fs from 'node:fs';
import * as B from '../docs/blueprint.js';
const [dir, out, every = 1] = process.argv.slice(2), J = f => JSON.parse(fs.readFileSync(`${dir}/${f}`)); fs.mkdirSync(out, { recursive: true });
const I = J('index.json'), C = J('cat.json'), memo = {}, G = f => memo[f] ||= J(f), why = {}; let n = 0, ok = 0, k = 0, slow = [], dev = [];
C.forEach((c, i) => { const cat = I.catalogs[i]; if (!cat.geo) return; for (const l of c) {
  let g; try { g = G(`geo/${cat.key}.${l[4]}.json`).lines[l[0]] } catch { continue } if (!g || k++ % every) continue; n++; const t = Date.now();
  try {
    const d = G(`detail/${cat.key}.${l[4]}.json`)[l[0]], b = d.branches?.[0]?.stations || []; if (b.length < 2) throw new Error('駅が2つない');
    const r = B.route(B.network(g), b[0].ll, b.at(-1).ll); if (!r) throw new Error('つながらない');
    const P = B.plan(r, B.along(r, d.branches.flatMap(b => b.stations)), { hsr: !!l[6], line: d.branches.flatMap(b => b.stations) }); fs.writeFileSync(`${out}/${l[0]}.net`, B.encode([P])); ok++; dev.push([Math.round(Math.max(...P.edges.map(e => e.off))), l[1]]);
    if (!P.edges.every(e => e.pis.every(p => p.p.every(Number.isFinite)))) throw new Error('数でない値');
  } catch (e) { const m = e.message; (why[m] ||= []).push(l[1]) }
  const ms = Date.now() - t; if (ms > 3000) slow.push(l[1] + ' ' + ms + 'ms');
} });
dev.sort((a, b) => b[0] - a[0]); console.log('ずれの大きい順', dev.slice(0, 15).map(d => d.join('m ')).join('、'), '／まんなか', dev[dev.length >> 1][0] + 'm');
console.log(n, '本のうち', ok, '本を変換'); for (const m in why) console.log(why[m].length, m, why[m].slice(0, 12).join('、')); console.log('遅い', slow.join('、'));
