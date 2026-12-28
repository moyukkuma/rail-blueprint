/* 画面なしで作って確かめる：node tools/make.mjs <railway-map/docs/data> <路線名> <駅> <駅> <出力.save> [足すもとのセーブ] */
import fs from 'node:fs';
import * as B from '../docs/blueprint.js';
const [dir, name, from, to, out, base] = process.argv.slice(2), J = f => JSON.parse(fs.readFileSync(`${dir}/${f}`));
const I = J('index.json'), C = J('cat.json'); let L; C.forEach((c, i) => c.forEach(l => { if (l[1] === name && I.catalogs[i].geo) L ||= { id: l[0], shard: l[4], hsr: l[6], key: I.catalogs[i].key } }));
if (!L) throw new Error('路線がありません：' + name);
const G = J(`geo/${L.key}.${L.shard}.json`), geo = G.lines[L.id], d = J(`detail/${L.key}.${L.shard}.json`)[L.id], st = B.faces(d.branches.flatMap(b => b.stations), G.y?.[L.id], name), f = n => st.find(s => s.name === n) || (() => { throw new Error('駅がありません：' + n) })();
const c = B.route(B.network(geo), (from ? f(from) : st[0]).ll, (to ? f(to) : d.branches[0].stations.at(-1)).ll); if (!c) throw new Error('つながる線がありません');
const old = base && (base.endsWith('.net') ? { net: new Uint8Array(fs.readFileSync(base)) } : await B.open(new Uint8Array(fs.readFileSync(base)))), R = B.plans(c, B.along(c, st), { hsr: !!L.hsr, line: st, tracks: process.env.TR, quad: process.env.QUAD || 'dir', share: process.env.SHARE, link: process.env.LINK && JSON.parse(process.env.LINK) }, old && B.readNet(old.net)); if (R.share) console.log('並ぶ区間', JSON.stringify(R.share), R.error || ''); if (!R.parts.length) process.exit(1); const P = { ...R.parts[0], edges: R.parts.flatMap(p => p.edges), nodes: R.parts.flatMap(p => p.nodes), length: R.parts.reduce((a, p) => a + p.length, 0), warn: R.parts.flatMap(p => p.warn), ends: R.parts.flatMap(p => p.ends) }; for (const e of P.ends) console.log('端', e.name, '→', e.on, e.list.map(x => x.key).join(' , '));
console.log(name, (P.length / 1000).toFixed(1) + 'km', P.nodes.length + '駅', '坂', P.levels.ramps.length, '角', P.edges.reduce((a, e) => a + e.pis.length, 0), '複線', P.edges.filter(e => e.tracks > 1).length, '速度', [...new Set(P.edges.map(e => e.limit))].join('/'), P.warn.join(' / '));
const t = Date.now(), net = B.encode(R.parts, old?.net); console.log('書き出し', Date.now() - t + 'ms', net.warn.join(), old ? JSON.stringify(B.clash(P, B.readNet(old.net))) : '');
fs.writeFileSync(out + '.net', net); fs.writeFileSync(out, await B.gzip(B.save(net, old?.header)));
fs.writeFileSync(out + '.json', JSON.stringify({ line: c.p, plan: P }));
