/* 鉄道路線図マップの線と駅を、ゲームで「計画」として開けるファイルに変える。
   画面には触らない。ブラウザでも Node でも動く（tools/make.mjs）。 */
import { through } from './through.js?1';
const R = 6371008.8, rad = Math.PI / 180;
export const merc = ([lon, lat]) => [R * lon * rad, R * Math.atanh(Math.sin(lat * rad))];
export const lonlat = ([x, y]) => [x / R / rad, Math.asin(Math.tanh(y / R)) / rad];
const scale = y => Math.cosh(y / R);                       // 平面の長さ ÷ 地面の長さ
const D = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const lerp = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];

/* ---- 線：平面の点の列と、始点からの地面の距離 ---- */
const measure = p => { const s = [0]; for (let i = 1; i < p.length; i++) s.push(s[i - 1] + D(p[i - 1], p[i]) / scale((p[i - 1][1] + p[i][1]) / 2)); return s };
function at(c, s) {
  const S = c.s; if (s <= 0) return c.p[0]; if (s >= S[S.length - 1]) return c.p[c.p.length - 1];
  let a = 0, b = S.length - 1; while (b - a > 1) { const m = a + b >> 1; S[m] <= s ? a = m : b = m }
  return lerp(c.p[a], c.p[b], (s - S[a]) / ((S[b] - S[a]) || 1));
}
const between = (c, a, b) => [at(c, a), ...c.p.filter((_, i) => c.s[i] > a + .5 && c.s[i] < b - .5), at(c, b)];
/* 点にいちばん近い所。[距離m, 線の上の位置m] */
function near(c, q) {
  const k = scale(q[1]); let best = [Infinity, 0];
  for (let i = 1; i < c.p.length; i++) {
    const a = c.p[i - 1], b = c.p[i], dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / l)) : 0;
    const d = Math.hypot(a[0] + dx * t - q[0], a[1] + dy * t - q[1]) / k; if (d < best[0]) best = [d, c.s[i - 1] + (c.s[i] - c.s[i - 1]) * t];
  }
  return best;
}

/* ---- 路線の線をつないで、駅から駅までの道をさがす ---- */
const JOIN = 60, OFF = 250;
export function network(parts) {
  const P = parts.map(q => { const p = q.c.map(merc); return { p, s: measure(p), q } }).filter(c => c.p.length > 1 && c.s[c.s.length - 1] > 1);
  const cuts = P.map(c => new Set([0, c.s[c.s.length - 1]]));
  P.forEach((c, i) => [c.p[0], c.p[c.p.length - 1]].forEach(e => P.forEach((o, j) => { if (i === j) return; const [d, s] = near(o, e), L = o.s[o.s.length - 1]; if (d <= JOIN && s > JOIN && s < L - JOIN) cuts[j].add(s) })));
  return { P, cuts };
}
export function route(net, A, B) {
  const { P } = net, cuts = net.cuts.map(c => new Set(c)), pin = [];
  for (const q of [A, B]) {
    let best = null; P.forEach((c, i) => { const [d, s] = near(c, merc(q)), w = d + (c.q.s === 'abolished' ? 1 : 0); if (!best || w < best[0]) best = [w, i, s] });
    if (!best || best[0] > OFF + 1) return null; cuts[best[1]].add(best[2]); pin.push(at(P[best[1]], best[2]));
  }
  const V = [], id = p => { for (let i = 0; i < V.length; i++) if (D(V[i].p, p) / scale(p[1]) <= (V[i].pin ? 1 : JOIN)) return i; V.push({ p, e: [] }); return V.length - 1 };
  const ends = pin.map(p => { V.push({ p, e: [], pin: 1 }); return V.length - 1 });
  P.forEach((c, i) => { const s = [...cuts[i]].sort((a, b) => a - b); for (let k = 1; k < s.length; k++) { if (s[k] - s[k - 1] < .5) continue; const a = id(at(c, s[k - 1])), b = id(at(c, s[k])), w = (s[k] - s[k - 1]) * (c.q.s === 'abolished' ? 1.3 : 1); V[a].e.push([b, w, i, s[k - 1], s[k]]); V[b].e.push([a, w, i, s[k], s[k - 1]]) } });
  /* 駅のすぐ近くで線が切れている所をつなぐ */
  for (const a of ends) V.forEach((v, b) => { if (a !== b && D(V[a].p, v.p) / scale(v.p[1]) <= JOIN) { V[a].e.push([b, 5, -1]); v.e.push([a, 5, -1]) } });
  const dist = V.map(() => Infinity), from = V.map(() => null), done = new Set(); dist[ends[0]] = 0;
  for (;;) { let u = -1; dist.forEach((d, i) => { if (!done.has(i) && d < Infinity && (u < 0 || d < dist[u])) u = i }); if (u < 0 || u === ends[1]) break; done.add(u); for (const e of V[u].e) if (dist[u] + e[1] < dist[e[0]]) { dist[e[0]] = dist[u] + e[1]; from[e[0]] = [u, e] } }
  if (dist[ends[1]] === Infinity) return null;
  const legs = []; for (let u = ends[1]; from[u]; u = from[u][0]) legs.unshift(from[u][1]);
  const p = [], k = [], v = [], n = [], x = []; let base = 0, known = 0, top = 0, plan = 0;
  for (const [, , i, a, b] of legs) {
    if (i < 0) continue;
    const c = P[i], lo = Math.min(a, b), hi = Math.max(a, b), g = between(c, lo, hi); if (b < a) g.reverse();
    if (p.length) base += D(p[p.length - 1], g[0]) / scale(g[0][1]);
    const f = (x, y) => { const s = Math.max(lo, x), e = Math.min(hi, y); return e <= s ? null : a < b ? [base + s - a, base + e - a] : [base + a - e, base + a - s] };
    for (const [x, y, t, z] of c.q.k || []) { const r = f(x, y); if (r) k.push([...r, t, z]) }
    for (const [x, y, z] of c.q.v || []) { const r = f(x, y); if (r) v.push([...r, z]) }
    for (const [x, y, z] of c.q.n || []) { const r = f(x, y); if (r) n.push([...r, z]) }
    for (const [m, rel, t] of c.q.x || []) if (m >= lo && m <= hi) x.push([a < b ? base + m - a : base + a - m, rel, t]);
    if (c.q.u) top = Math.max(top, c.q.u); if (c.q.q) plan = Math.max(plan, c.q.q);
    known += (hi - lo) * (c.q.m || 0); base += hi - lo;
    for (const q of g) if (!p.length || D(p[p.length - 1], q) > .5) p.push(q);
  }
  return p.length > 1 ? { p, s: measure(p), k, v, n, x, known: known / base, top, plan } : null;
}
/* 駅を、線の上の順番にならべる */
export function along(c, stations) {
  const m = new Map(), L = c.s[c.s.length - 1];
  for (const st of stations) { const [d, s] = near(c, merc(st.ll)); if (d > OFF) continue; const o = m.get(st.name); if (!o || d < o.d) m.set(st.name, { name: st.name, x: st.exchange, c: st.c, d, s: Math.max(0, Math.min(L, s)) }) }
  return [...m.values()].sort((a, b) => a.s - b.s);
}

/* ---- 全線：1つの路線の全部の駅を通る区間の並びを作る ----
   となりどうしの駅の組を線のつながりから求め、分かれる駅ではまっすぐな向きどうしを1本にして、長い順に並べる */
export function whole(net, stations, dead = false) {
  const P = net.P.filter(c => dead || c.q.s !== 'abolished'), sub = { ...net, P, cuts: net.cuts.filter((_, i) => dead || net.P[i].q.s !== 'abolished') }, cuts = sub.cuts.map(c => new Set(c)), S = [], lost = [];
  for (const st of stations) {
    if (!dead && st.status === 'abolished') continue; let q = merc(st.ll); if (S.some(x => x.name === st.name && D(x.q, q) / scale(q[1]) < 400)) continue;
    const h = P.map((c, i) => [...near(c, q), i]).filter(x => x[0] <= 900).sort((a, b) => a[0] - b[0]); if (!h.length) { lost.push(st.name); continue }
    const on = h.filter(x => x[0] <= h[0][0] + 60), far = h[0][0] > OFF * .8; if (far) q = at(P[h[0][2]], h[0][1]); for (const x of on) cuts[x[2]].add(x[1]); S.push({ ...st, ll: far ? lonlat(q) : st.ll, q, on });
  }
  /* 線の交わる所と駅を点にする */
  const V = [], cell = new Map(), key = (x, y) => x + ',' + y, id = p => { const R = JOIN * scale(p[1]), G = 200, x = Math.floor(p[0] / G), y = Math.floor(p[1] / G); for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const v of cell.get(key(x + i, y + j)) || []) if (V[v].st == null && D(V[v].p, p) <= R) return v; V.push({ p, e: [] }); const k = key(x, y); cell.set(k, [...(cell.get(k) || []), V.length - 1]); return V.length - 1 };
  const pin = new Map(); S.forEach((s, i) => { V.push({ p: s.q, e: [], st: i }); s.v = V.length - 1; for (const x of s.on) pin.set(x[2] + ':' + x[1], s.v) });
  P.forEach((c, i) => { const t = [...cuts[i]].sort((a, b) => a - b), v = t.map(x => pin.get(i + ':' + x) ?? id(at(c, x))); for (let k = 1; k < t.length; k++) if (v[k] !== v[k - 1]) { V[v[k]].e.push([v[k - 1], t[k] - t[k - 1]]); V[v[k - 1]].e.push([v[k], t[k] - t[k - 1]]) } });
  for (const s of S) V.forEach((v, b) => { if (b !== s.v && v.st == null && D(at(P[s.on[0][2]], s.on[0][1]), v.p) / scale(v.p[1]) <= JOIN) { V[s.v].e.push([b, 5]); v.e.push([s.v, 5]) } });
  /* となりの駅（ほかの駅を通らずに行ける駅） */
  let E = []; const N = S.map(() => []);
  S.forEach((s, i) => { const d = new Map([[s.v, 0]]), done = new Set(), q = [s.v]; while (q.length) { let k = 0; for (let j = 1; j < q.length; j++) if (d.get(q[j]) < d.get(q[k])) k = j; const u = q.splice(k, 1)[0]; if (done.has(u)) continue; done.add(u); if (u !== s.v && V[u].st != null) { if (V[u].st > i) E.push([i, V[u].st, d.get(u)]); continue } for (const [w, l] of V[u].e) if (d.get(u) + l < (d.get(w) ?? Infinity)) { d.set(w, d.get(u) + l); q.push(w) } } });
  /* 折り返さないと行けない組は、つながっていないとみなす */
  const back = c => { const L = c.s[c.s.length - 1]; for (let s = 60; s < L - 60; s += 30) { const a = at(c, s - 60), b = at(c, s), d = at(c, s + 60); if ((b[0] - a[0]) * (d[0] - b[0]) + (b[1] - a[1]) * (d[1] - b[1]) < -.2 * D(a, b) * D(b, d)) return true } return false };
  E = E.filter(e => (e.c = route(sub, S[e[0]].ll, S[e[1]].ll)) && !back(e.c));
  /* 途中の駅を飛ばす線（貨物線や上下で分かれた線）は、駅を通る道があれば使わない */
  E.sort((a, b) => a[2] - b[2]); for (const e of E) { const lim = e[2] * 1.35 + 150, d = new Map([[e[0], 0]]), q = [e[0]]; let hit = false; while (q.length && !hit) { let k = 0; for (let j = 1; j < q.length; j++) if (d.get(q[j]) < d.get(q[k])) k = j; const u = q.splice(k, 1)[0]; for (const f of N[u]) { const w = f[0] === u ? f[1] : f[0], x = d.get(u) + f[2]; if (x > lim || x >= (d.get(w) ?? Infinity)) continue; if (w === e[1]) { hit = true; break } d.set(w, x); q.push(w) } } if (!hit) { N[e[0]].push(e); N[e[1]].push(e) } else e.cut = 1 }
  E = E.filter(e => !e.cut);
  /* 駅ごとに、まっすぐつながる2本を組にする */
  const dir = (e, i) => { const L = e.c.s[e.c.s.length - 1], m = Math.min(400, L / 2), a = at(e.c, e[0] === i ? 0 : L), b = at(e.c, e[0] === i ? m : L - m), l = D(a, b) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l] }, mate = S.map(() => new Map());
  S.forEach((_, i) => { const M = E.filter(e => e[0] === i || e[1] === i).map(e => [e, dir(e, i)]), Q = []; for (let a = 0; a < M.length; a++) for (let b = 0; b < a; b++) Q.push([M[a][1][0] * M[b][1][0] + M[a][1][1] * M[b][1][1], M[a][0], M[b][0]]); for (const [d, a, b] of Q.sort((x, y) => x[0] - y[0])) if (d < -.3 && !mate[i].has(a) && !mate[i].has(b)) { mate[i].set(a, b); mate[i].set(b, a) } });
  const T = [], used = new Set(), walk = (e, i) => { const o = [i]; while (e && !used.has(e)) { used.add(e); i = e[0] === i ? e[1] : e[0]; o.push(i); o.len = (o.len || 0) + e[2]; e = mate[i].get(e) } return o };
  S.forEach((_, i) => { for (const e of E) if ((e[0] === i || e[1] === i) && !used.has(e) && !mate[i].has(e)) T.push(walk(e, i)) }); for (const e of E) if (!used.has(e)) T.push(walk(e, e[0]));
  T.sort((a, b) => b.len - a.len);
  /* 最短の道が駅の並びとずれる所（環状線など）は、区切って通す */
  const runs = [], seen = new Set(); for (const t of T) for (let i = 0; i < t.length - 1;) {
    let j = i + 1, c, st; while (j < t.length - 1 && !seen.has(S[t[j]].name)) j++; for (; j > i; j -= 1 + (j - i >> 4)) { if (t[i] === t[j]) continue; c = j === i + 1 ? E.find(e => e[0] === t[i] && e[1] === t[j])?.c || route(sub, S[t[i]].ll, S[t[j]].ll) : route(sub, S[t[i]].ll, S[t[j]].ll); if (!c) continue; const w = t.slice(i, j + 1).map(k => S[k]); st = along(c, w); if (st.length === w.length && st.every((x, k) => x.name === w[k].name) && Math.abs(c.s[c.s.length - 1] - w.slice(1).reduce((l, _, k) => l + E.find(e => e[0] === t[i + k] && e[1] === t[i + k + 1] || e[1] === t[i + k] && e[0] === t[i + k + 1])[2], 0)) < 1500 + (j - i) * 60) break }
    if (j <= i) { i++; continue } const a = S[t[i]].name, b = S[t[j]].name; runs.push({ c, stops: st, branch: [a, b].filter(x => seen.has(x)) }); for (const x of st) seen.add(x.name); i = j;
  }
  const got = new Set(runs.flatMap(r => r.stops.map(s => s.name))); return { runs, lost: [...lost, ...S.filter(s => !got.has(s.name)).map(s => s.name)] };
}

/* ---- 今あるセーブの駅から続ける ---- */
/* 近くにある、同じ名前の駅 */
function same(base, st, c) {
  if (!base) return null; const p = at(c, st.s); let best = null;
  for (const s of base.st) if (s.name === st.name) { const q = base.nodes[s.node], d = D(q, p) / scale(p[1]); if (d < 300 && (!best || d < best.d)) best = { d, node: s.node, p: [q[0], q[1]], level: q[2] } }
  return best;
}
/* つなぐ相手になれる駅：近くにあって、dir の向きへまっすぐ続けられる線路があるもの。out はそこから先へのびる向き。
   線路の途中の駅（branch）からは枝分かれになる */
function openEnds(base, st, c, dir, o) {
  if (!base) return []; const p = at(c, st.s), l0 = Math.hypot(...dir) || 1, r = [];
  for (const s of base.st) {
    const q = base.nodes[s.node], d = D(q, p) / scale(p[1]), es = base.at.get(s.node) || []; if (d > 600 || !es.length || !Number.isInteger(q[2])) continue;
    for (const x of es) {
      const e = base.edges[x], end = e.b === s.node ? 1 : 0, z = end ? e.p[e.p.length - 2] : e.p[1], l = D(z, q); if (l < 1 || e.a === e.b || !e.tr.every(t => t.joined)) continue;
      const out = [(q[0] - z[0]) / l, (q[1] - z[1]) / l], dot = (out[0] * dir[0] + out[1] * dir[1]) / l0; if (dot < (es.length > 1 ? .7 : .5)) continue;
      const f = follows(base, s.node, o.line || [], x), branch = es.length > 1; r.push({ d, dot, branch, node: s.node, p: [q[0], q[1]], level: q[2], out, end, tr: e.tr, name: s.name, next: f.name || '', hsr: !!e.hsr, mine: !branch && s.name === st.name && !!e.hsr === !!o.hsr && f.on, key: s.name + '|' + (f.name || '') + (branch ? '|枝' : '') });
    }
  }
  return r.sort((a, b) => a.d - b.d || b.dot - a.dot);
}
/* その線路の先にある次の駅が、これから足す路線の駅でもあるか。東京で東北新幹線と東海道新幹線をつなげないための判定 */
function follows(base, node, line, first) {
  const st = new Map(base.st.map(s => [s.node, s.name])), seen = new Set([node]), q = [node];
  while (q.length) { const n = q.pop(); for (const i of base.at.get(n) || []) { if (n === node && first != null && i !== first) continue; const e = base.edges[i], m = e.a === n ? e.b : e.a; if (seen.has(m)) continue; seen.add(m); if (!st.has(m)) { q.push(m); continue } const p = base.nodes[m]; return { name: st.get(m), on: line.some(s => s.name === st.get(m) && D(merc(s.ll), p) / scale(p[1]) < 400) } } }
  return {};
}
/* 2つの駅が、ほかの駅をはさまずに線路でつながっているか */
function sameLine(base, a, b, c, o) { return (base.at.get(a) || []).some(i => { const e = base.edges[i]; if (!!e.hsr !== !!o.hsr) return false; const n = e.p.length, m = lerp(e.p[(n - 1) >> 1], e.p[n >> 1], .5); return near(c, m)[0] < 120 }) }
function linked(base, a, b) { const stop = new Set(base.st.map(s => s.node)), seen = new Set([a]), q = [a]; while (q.length) { const n = q.pop(); for (const i of base.at.get(n) || []) { const e = base.edges[i], m = e.a === n ? e.b : e.a; if (m === b) return true; if (!seen.has(m) && !stop.has(m)) { seen.add(m); q.push(m) } } } return false }

/* ---- 今ある線路と並ぶ区間は、横にずらす ---- */
/* 地図では、山手線と京浜東北線のように別々の線路でも同じ位置に描かれていることがある。
   新しい線を25mごとに見て、同じ向きに走る今の線路から SIDE m 以上はなれるように、少しずつ横へ寄せる */
const SIDE = 30, FAR = 150, SAMPLE = 25, XS = 2.5;
function smooth(e) {
  if (e.sm) return e.sm; const p = e.p, k = scale(p[0][1]), I = p.map((_, i) => i), th = p.map((b, j) => { if (!j || j === p.length - 1) return 0; const a = p[j - 1], c = p[j + 1], t = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]); return Math.abs(Math.atan2(Math.sin(t), Math.cos(t))) });
  const tl = p.map((b, j) => !th[j] || !(b[3] > 0) ? 0 : Math.min(b[3] * Math.tan(th[j] / 2), D(p[j - 1], b) / k * .5, D(b, p[j + 1]) / k * .5)); return e.sm = curve(p, I, { tl, th });
}
function beside(c, base, S) {
  const L = c.s[c.s.length - 1], N = Math.max(2, Math.ceil(L / SAMPLE)), ds = L / N, skip = new Set(); for (const s of S) if (s.old) for (const i of base.at.get(s.old.node) || []) skip.add(i);
  const G = 400, grid = new Map(), key = (x, y) => x + ',' + y, P = []; for (let i = 0; i <= N; i++) P.push(at(c, i * ds));
  const want = new Set(); for (const p of P) for (let x = -1; x < 2; x++) for (let y = -1; y < 2; y++) want.add(key(Math.floor(p[0] / G) + x, Math.floor(p[1] / G) + y));
  base.edges.forEach((e, i) => { if (skip.has(i)) return; const p = smooth(e); for (let j = 1; j < p.length; j++) { const a = p[j - 1], b = p[j], n = Math.max(1, Math.ceil(D(a, b) / (G / 2))), seen = new Set(); for (let m = 0; m <= n; m++) { const q = lerp(a, b, m / n), k = key(Math.floor(q[0] / G), Math.floor(q[1] / G)); if (seen.has(k) || !want.has(k)) continue; seen.add(k); if (!grid.has(k)) grid.set(k, []); grid.get(k).push([a, b, e]) } } });
  if (!grid.size) return null;
  /* 地下を走る線路と地上の線は、並んでいても重ならない */
  const under = s => c.k.some(k => k[2] === 't' && k[1] - k[0] >= 100 && k[0] <= s && s <= k[1]), nrm = [], O = []; let hit = 0;
  for (let i = 0; i <= N; i++) {
    const a = P[Math.max(0, i - 1)], b = P[Math.min(N, i + 1)], l = D(a, b) || 1, u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], n = [-u[1], u[0]], k = scale(P[i][1]), low = under(i * ds), set = []; nrm.push([n[0] * k, n[1] * k]);
    for (let x = -1; x < 2; x++) for (let y = -1; y < 2; y++) for (const [q, w, e] of grid.get(key(Math.floor(P[i][0] / G) + x, Math.floor(P[i][1] / G) + y)) || []) {
      const dx = w[0] - q[0], dy = w[1] - q[1], m = Math.hypot(dx, dy) || 1, par = Math.abs(dx * u[0] + dy * u[1]) / m; if (par < .94) continue;
      const den = dx * u[0] + dy * u[1], t = ((P[i][0] - q[0]) * u[0] + (P[i][1] - q[1]) * u[1]) / den; if (t < -.02 || t > 1.02) continue;
      const o = ((q[0] + dx * t - P[i][0]) * n[0] + (q[1] + dy * t - P[i][1]) * n[1]) / k; if (Math.abs(o) > FAR + SIDE) continue;
      const lv = e.p[0][2] + (e.p[e.p.length - 1][2] - e.p[0][2]) * .5; if (low !== (lv < 0 && e.p.every(z => z[2] < 0))) continue; if (!set.some(z => Math.abs(z - o) < 1)) set.push(o); if (Math.abs(o) < SIDE - 5) hit++;
    }
    O.push(set);
  }
  if (hit < 4) return null;
  const M = 2 * Math.round(FAR / XS) + 1, x = j => (j - (M - 1) / 2) * XS, best = [], prev = []; let cur = new Float64Array(M).fill(Infinity);
  const cost = (i, j) => { let v = Math.abs(x(j)) * .012; for (const o of O[i]) { const g = SIDE - Math.abs(x(j) - o); if (g > .5) v += 1 + g / SIDE * 5 } return v };
  for (let j = 0; j < M; j++) if (!S[0].old || x(j) === 0) cur[j] = cost(0, j);
  for (let i = 1; i <= N; i++) { const nx = new Float64Array(M).fill(Infinity), pv = new Int8Array(M); for (let j = 0; j < M; j++) { for (const d of [0, -1, 1]) { const f = j - d; if (f < 0 || f >= M) continue; const v = cur[f] + (d ? .9 : 0); if (v < nx[j]) { nx[j] = v; pv[j] = d } } nx[j] += cost(i, j) } prev.push(pv); cur = nx }
  let j = (M - 1) / 2; if (!S[S.length - 1].old) for (let q = 0; q < M; q++) if (cur[q] < cur[j]) j = q;
  const X = new Float64Array(N + 1); for (let i = N; i >= 0; i--) { X[i] = x(j); if (i) j -= prev[i - 1][j] }
  /* 寄せ始めと寄せ終わりをなめらかにする */
  const Y = X.map((_, i) => { let a = 0, n = 0; for (let k = -6; k <= 6; k++) { const m = i + k; if (m < 0 || m > N) continue; a += X[m]; n++ } return a / n }); if (S[0].old) Y[0] = 0; if (S[S.length - 1].old) Y[N] = 0;
  if (!Y.some(v => Math.abs(v) > 1)) return null;
  const p = P.map((q, i) => [q[0] + nrm[i][0] * Y[i], q[1] + nrm[i][1] * Y[i]]), sm = measure(p), f = s => { const t = Math.max(0, Math.min(N, s / ds)), i = Math.min(N - 1, Math.floor(t)); return sm[i] + (sm[i + 1] - sm[i]) * (t - i) }, tr = v => v.map(([a, b, ...z]) => [f(a), f(b), ...z]);
  let len = 0, over = 0; for (let i = 0; i <= N; i++) { if (Math.abs(Y[i]) > 5) len += ds; if (O[i].some(o => Math.abs(Y[i] - o) < SIDE * .5)) over += ds }
  return { c: { p, s: sm, k: tr(c.k), v: tr(c.v), n: tr(c.n), x: (c.x || []).map(([m, ...z]) => [f(m), ...z]), known: c.known, top: c.top, plan: c.plan }, f, len, over };
}

/* ---- 高さ：トンネルは下、橋・高架は上。駅は平らに、坂はゲームの長さで。いちばん無理のない組み合わせを選ぶ ---- */
const RAMP = 200, STEP = 10, RN = RAMP / STEP, REST = 3;
/* 高架にする区間。橋・高架（b）と、橋の登録はないが重なりの順が1以上の所（e）をつなげ、
   そのあいだに残った短い盛土や登録の切れ目もうめる */
function raised(k) {
  const g = groups(k.filter(q => q[2] === 'b' || q[2] === 'e' && q[3] > 0), 25), e = groups(k.filter(q => q[2] !== 't'), 25), o = [];
  for (const [a, b] of g) { const l = o[o.length - 1]; if (l && a > l[1] && !k.some(q => q[2] === 't' && q[0] < a && q[1] > l[1]) && (a - l[1] < 300 && b - a >= 100 && l[1] - l[0] >= 100 || a - l[1] < 1500 && e.some(q => q[0] <= l[1] + 25 && q[1] >= a - 25))) l[1] = b; else if (l && a <= l[1]) l[1] = Math.max(l[1], b); else o.push([a, b]) }
  return o;
}
/* 今ある線路と交わる所。[新しい線の上の位置m, 今ある線路の高さ, 交わりの浅さで広げた幅m] */
function crosses(c, base) {
  const G = 400, grid = new Map(), out = [], k = scale(c.p[0][1]), side = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  for (const e of base.edges) for (let i = 1; i < e.p.length; i++) { const a = e.p[i - 1], b = e.p[i], S = [a, b], n = Math.max(1, Math.ceil(D(a, b) / (G / 2))), was = new Set(); for (let j = 0; j <= n; j++) { const q = lerp(a, b, j / n), K = Math.floor(q[0] / G) + ',' + Math.floor(q[1] / G); if (was.has(K)) continue; was.add(K); if (!grid.has(K)) grid.set(K, []); grid.get(K).push(S) } }
  for (let i = 1; i < c.p.length; i++) {
    const a = c.p[i - 1], b = c.p[i], L = D(a, b), hit = new Set(), n = Math.max(1, Math.ceil(L / (G / 2))); if (!L) continue;
    for (let j = 0; j <= n; j++) { const q = lerp(a, b, j / n); for (let x = -1; x < 2; x++) for (let y = -1; y < 2; y++) for (const S of grid.get((Math.floor(q[0] / G) + x) + ',' + (Math.floor(q[1] / G) + y)) || []) hit.add(S) }
    for (const [p, q] of hit) { const u = side(p, q, a), v = side(p, q, b), w = side(a, b, p), z = side(a, b, q); if (u * v >= 0 || w * z >= 0) continue; const t = u / (u - v), f = w / (w - z), sin = Math.abs((b[0] - a[0]) * (q[1] - p[1]) - (b[1] - a[1]) * (q[0] - p[0])) / L / (D(p, q) || 1); out.push([c.s[i - 1] + L * t / k, (p[2] || 0) + ((q[2] || 0) - (p[2] || 0)) * f, Math.min(200, 40 / Math.max(.1, sin))]) }
  }
  return out;
}
export function levels(c, flats, o, ends = [], X = []) {
  const N = Math.ceil(c.s[c.s.length - 1] / STEP), want = new Int8Array(N + 1), soft = new Float64Array(N + 1), fix = new Uint8Array(N + 1);
  for (const [t, l, min] of [['b', o.up, o.minB], ['t', -o.down, o.minT]]) if (l) for (const [a, b] of t === 'b' ? raised(c.k) : groups(c.k.filter(k => k[2] === t), 25)) if (b - a >= min) for (let i = Math.floor(a / STEP); i <= Math.min(N, Math.ceil(b / STEP)); i++) want[i] = l;
  for (const [a, b] of flats) for (let i = Math.max(0, Math.floor(a / STEP)); i <= Math.min(N, Math.ceil(b / STEP)); i++) fix[i] = 1;
  /* 地図の登録で、交わる相手より上（下）と分かっている所。同じ高架（地下）どうしなら、もう1段上（下）を通す */
  const G = (c.x || []).filter(q => q[2] > 0 && o.up > 0 || q[2] < 0 && o.down > 0).map(q => [q[0], q[2] > 0 ? o.up + 1 : -o.down - 1]);
  const lo = Math.min(-o.down, ...ends.filter(e => e != null)) - (X.length || G.length ? 2 : 0), hi = Math.max(o.up, ...ends.filter(e => e != null)) + (X.length || G.length ? 2 : 0), W = hi - lo + 1, cost = (i, l) => { const w = want[i]; if (w === l) return 0; if (!w) return Math.abs(l) * (l < 0 ? 1.3 : o.hsr ? .3 : 1); if (!l) return w > 0 ? 9 : 4; return Math.sign(w) === Math.sign(l) ? 1 : 60 };
  const sag = i => { const a = at(c, i * STEP), b = at(c, (i + RN) * STEP), m = at(c, (i + RN / 2) * STEP), L = D(a, b) || 1; return Math.abs((b[0] - a[0]) * (m[1] - a[1]) - (b[1] - a[1]) * (m[0] - a[0])) / L / scale(m[1]) };
  const cum = Array.from({ length: W }, (_, l) => { const s = new Float64Array(N + 2); for (let i = 0; i <= N; i++) s[i + 1] = s[i] + cost(i, l + lo); return s }), fc = new Uint32Array(N + 2); for (let i = 0; i <= N; i++) fc[i + 1] = fc[i] + fix[i];
  /* 今ある線路と交わる所では、1段以上はなれた高さにする */
  const no = Array.from({ length: W }, (_, l) => { const s = new Float64Array(N + 2), v = new Uint8Array(N + 1); const put = (x, w, z) => { for (let i = Math.max(0, Math.floor((x - w) / STEP)); i <= Math.min(N, Math.ceil((x + w) / STEP)); i++) v[i] = Math.max(v[i], z) };
    for (const [x, h, w] of X) { let e = null; for (const q of c.x || []) if (Math.abs(q[0] - x) < 80 && (!e || Math.abs(q[0] - x) < Math.abs(e[0] - x))) e = q; const d = l + lo - h; if (Math.abs(d) < .99) put(x, w, 200); else if (e && e[1] * d < 0) put(x, w, 60) }
    for (const [x, t] of G) if (t > 0 ? l + lo < t : l + lo > t) put(x, 50, 4); for (let i = 0; i <= N; i++) s[i + 1] = s[i] + v[i] * 2; return s });
  const best = Array.from({ length: N + 1 }, () => new Float64Array(W).fill(Infinity)), prev = Array.from({ length: N + 1 }, () => new Int8Array(W)); best[0].fill(0);
  for (let l = 0; l < W; l++) best[0][l] = ends[0] != null && ends[0] !== l + lo ? Infinity : cost(0, l + lo);
  const jump = RN + REST;                                   // 坂のあとに短い平らな所を置く
  for (let i = 1; i <= N; i++) for (let l = 0; l < W; l++) {
    best[i][l] = best[i - 1][l] + cost(i, l + lo) + no[l][i + 1] - no[l][i]; prev[i][l] = 0;
    if (i >= jump) for (const d of [-1, 1]) {
      const f = l - d, j = i - jump; if (f < 0 || f >= W || best[j][f] === Infinity || fc[j + RN + 1] - fc[j]) continue;
      const h = j + RN / 2, r = best[j][f] + cum[f][h] - cum[f][j + 1] + cum[l][i + 1] - cum[l][h] + 5 + sag(j) * .8 + no[f][j + jump - REST + 1] - no[f][j + 1] + no[l][i + 1] - no[l][j + 1];
      if (r < best[i][l]) { best[i][l] = r; prev[i][l] = d }
    }
  }
  let l = 0; if (ends[1] != null) l = ends[1] - lo; else for (let q = 1; q < W; q++) if (best[N][q] < best[N][l]) l = q;
  if (!(best[N][l] < Infinity)) throw new Error('今ある駅の高さに合わせられませんでした。もう少し先の駅までの区間を選んでください。');
  const ramps = []; for (let i = N; i > 0;) { const d = prev[i][l]; if (!d) { i--; continue } i -= jump; l -= d; ramps.unshift([i * STEP, i * STEP + RAMP, l + lo, l + lo + d]) }
  return { start: l + lo, ramps, at: s => { let v = l + lo; for (const r of ramps) if (s >= (r[0] + r[1]) / 2) v = r[3]; return v } };
}
function groups(k, gap) { const o = []; for (const [a, b] of k.map(x => [x[0], x[1]]).sort((x, y) => x[0] - y[0])) { const e = o[o.length - 1]; if (e && a - e[1] <= gap) e[1] = Math.max(e[1], b); else o.push([a, b]) } return o }

/* ---- 曲線：線を、直線と円弧の角の点にする ---- */
const CAP = 1796, CAPH = 7184;
function corners(q, held, o) {   // q: 点の列。held: 動かさない点の番号
  const n = q.length, cap = o.hsr ? CAPH : CAP, keep = new Set([0, n - 1, ...held]), bad = new Set(), k = scale(q[0][1]);
  const thin = (a, b) => { let m = 0, x = -1; const L = D(q[a], q[b]) || 1; for (let i = a + 1; i < b; i++) { const d = L < 1.01 ? D(q[i], q[a]) : Math.abs((q[b][0] - q[a][0]) * (q[i][1] - q[a][1]) - (q[b][1] - q[a][1]) * (q[i][0] - q[a][0])) / L; if (d > m) { m = d; x = i } } if (m / k > o.tol * .6) { keep.add(x); thin(a, x); thin(x, b) } };
  { const h = [...keep].sort((a, b) => a - b); for (let i = 1; i < h.length; i++) if (!o.lock.has(h[i - 1] + ',' + h[i])) thin(h[i - 1], h[i]) }
  const fixed = new Set([0, n - 1, ...held]); let out;
  for (let round = 0; round < 60; round++) {
    let I = [...keep].sort((a, b) => a - b); out = radii(q, I, cap, k);
    /* 急すぎる曲線は、角をへらしてゆるめる */
    let tight = -1; out.r.forEach((r, i) => { if (r && r < o.rmin && (tight < 0 || r < out.r[tight])) tight = i });
    if (tight >= 0) {
      const can = [tight, tight - 1, tight + 1].filter(i => i > 0 && i < I.length - 1 && !fixed.has(I[i]));
      if (can.length) { let b = null; for (const i of can) { const J = I.filter((_, x) => x !== i), r = Math.min(...radii(q, J, cap, k).r.filter(Boolean), 1e9), d = D(q[I[i]], foot(q[I[i]], q[I[i - 1]], q[I[i + 1]])) / k, w = Math.min(r, o.rmin) - d * 1.5; if (!b || w > b[0]) b = [w, i] } bad.add(I[b[1]]); keep.delete(I[b[1]]); continue }
    }
    const f = curve(q, I, out), add = new Map();
    for (let i = 1; i < n - 1; i++) { if (keep.has(i) || bad.has(i)) continue; let d = Infinity; for (let j = 1; j < f.length; j++) d = Math.min(d, D(q[i], foot(q[i], f[j - 1], f[j]))); d /= k; if (d > o.tol) { let s = 0; while (I[s + 1] < i) s++; if (o.lock.has(I[s] + ',' + I[s + 1])) continue; if (!add.has(s) || add.get(s)[0] < d) add.set(s, [d, i]) } }
    if (!add.size) break; for (const [, i] of add.values()) keep.add(i);
  }
  const I = [...keep].sort((a, b) => a - b); out = radii(q, I, cap, k);
  return I.map((i, j) => ({ i, p: q[i], r: out.r[j] }));
}
const foot = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0; return [a[0] + dx * t, a[1] + dy * t] };
function radii(q, I, cap, k) {
  const m = I.length, th = new Float64Array(m), L = []; for (let j = 1; j < m; j++) L.push(D(q[I[j - 1]], q[I[j]]) / k);
  for (let j = 1; j < m - 1; j++) { const a = q[I[j - 1]], b = q[I[j]], c = q[I[j + 1]]; let t = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]); th[j] = Math.abs(Math.atan2(Math.sin(t), Math.cos(t))) }
  const T = [...th].map(t => Math.tan(t / 2)), tl = new Float64Array(m), r = Array(m).fill(0);
  for (let j = 1; j < m - 1; j++) if (th[j] > 1e-5) { const x = L[j - 1] * T[j] / (T[j] + T[j - 1]), y = L[j] * T[j] / (T[j] + T[j + 1]); tl[j] = Math.min(x, y, cap * T[j]) }
  for (let g = 0; g < 2; g++) for (let j = 1; j < m - 1; j++) if (tl[j]) tl[j] = Math.max(tl[j], Math.min(L[j - 1] - tl[j - 1], L[j] - tl[j + 1], cap * T[j]));
  for (let j = 1; j < m - 1; j++) if (tl[j]) r[j] = tl[j] / T[j] * .995;
  return { r, tl, th };
}
function curve(q, I, { tl, th }) {
  const o = [q[I[0]]], k = scale(q[0][1]);
  for (let j = 1; j < I.length - 1; j++) {
    const b = q[I[j]], a = q[I[j - 1]], c = q[I[j + 1]]; if (!tl[j]) { o.push(b); continue }
    const p = lerp(b, a, tl[j] * k / D(a, b)), s = lerp(b, c, tl[j] * k / D(b, c)), w = Math.cos(th[j] / 2), n = Math.max(2, Math.ceil(th[j] / .12));
    for (let i = 0; i <= n; i++) { const t = i / n, A = (1 - t) ** 2, B = 2 * t * (1 - t) * w, C = t * t, z = A + B + C; o.push([(A * p[0] + B * b[0] + C * s[0]) / z, (A * p[1] + B * b[1] + C * s[1]) / z]) }
  }
  o.push(q[I[I.length - 1]]); return o;
}

/* ---- 全体 ---- */
export const DEFAULTS = { up: 1, down: 1, minB: 50, minT: 100, piece: 500, platform: 0, cars: 0, tol: 12, speed: true, tracks: 0, quad: 'dir', pass: 'auto', rmin: 120 };
const mode = (iv, a, b, share) => { const w = {}; let t = 0; for (const [x, y, z] of iv) { const d = Math.min(b, y) - Math.max(a, x); if (d > 0) { w[z] = (w[z] || 0) + d; t += d } } return t >= (b - a) * share ? +Object.keys(w).sort((x, y) => w[y] - w[x])[0] : 0 };
/* 線路の数。o.tracks が 1・2・4 ならその数、0 なら登録に合わせる（複々線は、区間の6割より多くが4本以上のとき） */
function count(c, a, b, o) {
  if (+o.tracks) return +o.tracks; const n = mode(c.n, a, b, .3) || (o.hsr ? 2 : 1); if (n < 2) return 1; if (o.hsr) return 2;
  let q = 0, t = 0; for (const [x, y, z] of c.n) { const d = Math.min(b, y) - Math.max(a, x); if (d > 0) { t += d; if (z >= 4) q += d } } return q > t * .6 && t > (b - a) * .6 ? 4 : 2;
}
/* 今ある線路と並ぶ区間があるとき、'beside'（横に並べる）か 'use'（今ある線路を使い、残りだけ足す）で計画を分ける。
   戻り値の parts が計画のリスト。share は選べるときだけ入る */
export function plans(c, stops, opt = {}, base = null) {
  const o = { ...DEFAULTS, ...opt }, n = stops.length, all = stops.map(s => { if (!base) return []; const p = at(c, s.s); return base.st.filter(x => x.name === s.name && D(base.nodes[x.node], p) / scale(p[1]) < 300).map(x => x.node) }), old = [], run = [];
  for (let i = 0; i + 1 < n; i++) { let hit = false; for (const a of all[i]) for (const b of all[i + 1]) if (!hit && sameLine(base, a, b, c, o) && linked(base, a, b)) { hit = true; if (run[i - 1] !== true) old[i] = a; old[i + 1] = b } run.push(hit) }
  const k = run.filter(Boolean).length; if (!k) return { parts: [plan(c, stops, opt, base)] };
  /* 共用が終わる駅が今の線路の端なら、同じ路線の続きとみなす */
  const edge = stops.map((_, i) => i).filter(i => i && i < n - 1 && run[i - 1] !== run[i]), auto = edge.every(i => (base.at.get(old[i]) || []).length === 1) ? 'use' : 'beside', share = { mode: o.share || auto, count: k, from: stops[run.indexOf(true)].name, to: stops[run.lastIndexOf(true) + 1].name };
  if (share.mode === 'beside') try { return { parts: [plan(c, stops, opt, base)], share } } catch (e) { return { parts: [], share, error: e.message } }
  if (k === n - 1) return { parts: [], share, error: 'この区間は、もう全部入っています。' };
  const parts = []; for (let i = 0; i < n - 1;) { if (run[i]) { i++; continue } let j = i; while (j < n - 1 && !run[j]) j++; const S = stops.slice(i, j + 1); try { parts.push(plan(c, S, { ...opt, own: 0, branch: [i ? S[0].name : '', j < n - 1 ? S[S.length - 1].name : '', ...(opt.branch || [])].filter(Boolean) }, base)) } catch (e) { return { parts: [], share, error: e.message } } i = j }
  return { parts, share };
}
export function plan(c, stops, opt = {}, base = null) {
  const o = { ...DEFAULTS, ...opt }, warn = [], ends = [], moved = [];
  const given = c;
  /* つくりの登録がほとんどない線（計画線など）は、選んだ高さを全体に使う */
  if (o.blank && (c.known < .5 || c.plan)) c = { ...c, n: [[0, c.s[c.s.length - 1], 2]], k: [[0, c.s[c.s.length - 1], o.blank > 0 ? 'b' : 't', o.blank]] };
  let S = stops.map(s => ({ ...s, old: same(base, s, c) }));
  if (base) {
    /* 線路の端にある同じ駅からは、そのまま続ける */
    S.forEach((s, i) => {
      const was = s.old, z = i === S.length - 1; s.old = null;
      if (!i || z) {
        const p = at(c, s.s), q = at(c, s.s + (i ? -300 : 300)), list = openEnds(base, s, c, [q[0] - p[0], q[1] - p[1]], o), want = o.link?.[s.name];
        s.old = want === 'no' ? null : list.find(x => x.key === want) || list.find(x => x.name === s.name && x.d < 300 && (o.branch?.includes(s.name) && x.node >= (o.own || 0) || !x.branch && (x.mine || through(s.name, x.next, S[i ? i - 1 : 1].name)))) || null;
        if (list.length) ends.push({ name: s.name, list, on: s.old?.key || 'no' }); if (s.old) return;
      }
      if (was) { s.near = was; if (!ends.some(e => e.name === s.name)) moved.push(s.name) }
    });
    if (moved.length) warn.push(`もうある駅（${moved.slice(0, 3).join('、')}${moved.length > 3 ? `など${moved.length}駅` : ''}）は、別の駅にして横に並べます`);
    /* 残った区間だけの線にする */
    const a = S[0].s, b = S[S.length - 1].s, cut = v => v.map(([x, y, ...z]) => [Math.max(x, a) - a, Math.min(y, b) - a, ...z]).filter(v => v[1] > v[0]), p = between(c, a, b);
    c = { p, s: measure(p), k: cut(c.k), v: cut(c.v), n: cut(c.n), x: (c.x || []).map(([m, ...z]) => [m - a, ...z]), known: c.known, top: c.top, plan: c.plan }; for (const s of S) s.s -= a;
  }
  if (base && o.beside !== false) { const b = beside(c, base, S); if (b) { c = b.c; for (const s of S) s.s = b.f(s.s); warn.push(`今ある線路と並ぶ区間（${(b.len / 1000).toFixed(1)}km）は、線路を横にずらしました`) } }
  const L = c.s[c.s.length - 1];
  /* 線の向きが急に変わる所（スイッチバックなど）は、1本の線路にできない */
  for (let s = 100; s < L - 100; s += 20) { const a = at(c, s - 80), b = at(c, s), d = at(c, s + 80), t = Math.atan2(d[1] - b[1], d[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]); if (Math.abs(Math.atan2(Math.sin(t), Math.cos(t))) > 2) throw new Error('線路の向きが逆になる所（スイッチバックなど）があります。その手前までの区間を選んでください。') }
  /* ホームが入らない駅は、ホームを短くするか、とばす */
  const CLR = 30, out = [];
  /* ホームの長さ。1両20m。o.platform が 0 なら駅ごとの両数、-1 なら路線でいちばん長い両数にそろえる */
  const cars = s => +o.platform > 0 ? +o.platform : Math.max(60, Math.min(400, 20 * ((+o.platform < 0 ? o.cars : s.c || o.cars) || 5)));
  for (const s of S) {
    const p = out[out.length - 1]; s.len = o.short?.has(s.name) ? Math.min(100, cars(s)) : cars(s);
    if (p) {
      const gap = s.s - p.s, need = () => (p.end ? p.len : p.len / 2) + s.len / 2 + 2 * CLR + 40, was = [p.len, s.len]; while (need() > gap && Math.max(p.len, s.len) > 60) p.len > s.len ? p.len -= 20 : s.len -= 20;
      if (need() > gap) { p.len = was[0]; if (s === S[S.length - 1] && out.length > 1) { warn.push(`「${p.name}」は次の駅と近すぎるため、外しました`); out.pop(); s.len = was[1] } else { warn.push(`「${s.name}」は前の駅と近すぎるため、外しました`); continue } }
    }
    s.end = !out.length; out.push(s);
  }
  if (out.length < 2) throw new Error('駅が2つ以上入る区間を選んでください。'); S = out; S[S.length - 1].end = true;
  /* 駅の両側に、ホームとまっすぐ並ぶ点を置く */
  S.forEach((s, i) => { const h = s.end ? s.len + CLR : s.len / 2 + CLR; s.a = i ? s.s - h : null; s.b = i < S.length - 1 ? s.s + h : null; if (s.old) s.p = s.old.p; else if (s.end) s.p = at(c, s.s); else { const p = at(c, s.a), q = at(c, s.b); s.p = lerp(p, q, (s.s - s.a) / (s.b - s.a)) }
    s.mv = [0, 0]; if (s.near) { const p = at(c, s.a ?? s.s), q = at(c, s.b ?? s.s), l = D(p, q) || 1, n = [-(q[1] - p[1]) / l, (q[0] - p[0]) / l], k = scale(s.p[1]), g = SIDE - Math.abs((s.p[0] - s.near.p[0]) * n[0] + (s.p[1] - s.near.p[1]) * n[1]) / k; if (g > 0) { const d = ((s.p[0] - s.near.p[0]) * n[0] + (s.p[1] - s.near.p[1]) * n[1] < 0 ? -1 : 1) * g * k; s.mv = [n[0] * d, n[1] * d]; s.p = [s.p[0] + s.mv[0], s.p[1] + s.mv[1]] } } });
  const H = levels(c, S.map(s => [s.a ?? s.s, s.b ?? s.s]), o, [S[0].old?.level, S[S.length - 1].old?.level], base ? crosses(c, base) : []), nodes = S.map(s => ({ name: s.name, p: s.p, level: H.at(s.s), len: s.len, s: s.s, old: s.old })), edges = [];
  for (let i = 1; i < S.length; i++) {
    const a = S[i - 1].b, b = S[i].a, q = between(c, a, b), qs = measure(q), base = a, held = [], lock = new Set();
    for (const [j, st] of [[0, S[i - 1]], [q.length - 1, S[i]]]) if (st.old) { const h = (st.len + CLR) * scale(st.p[1]); q[j] = [st.p[0] + st.old.out[0] * h, st.p[1] + st.old.out[1] * h] } else if (st.mv[0] || st.mv[1]) q[j] = [q[j][0] + st.mv[0], q[j][1] + st.mv[1]];
    const put = s => { const t = s - base; if (t < 25) return 0; if (qs[qs.length - 1] - t < 25) return q.length - 1; let j = qs.findIndex(x => x >= t - 1); if (j < 0) j = qs.length - 1; if (Math.abs(qs[j] - t) > 1) { q.splice(j, 0, at(c, s)); qs.splice(j, 0, t); for (let h = 0; h < held.length; h++) if (held[h] >= j) held[h]++ } return j };
    const rs = H.ramps.filter(r => r[0] >= a - 1 && r[1] <= b + 1);
    for (const r of rs) { held.push(put(r[0] - 4)); held.push(put(r[1] + 4)) }
    for (let h = 0; h < held.length; h += 2) lock.add(held[h] + ',' + held[h + 1]);
    /* 駅の点も角になるので、前後の駅をふくめて曲線を決める */
    const all = [S[i - 1].p, ...q, S[i].p], sh = new Set([...lock].map(x => x.split(',').map(v => +v + 1).join(',')));
    const C = corners(all, [1, all.length - 2, ...held.map(h => h + 1)], { ...o, lock: sh }), sa = S[i - 1].s, sb = S[i].s;
    const pis = C.slice(1, -1).map(x => { const s = base + (qs[x.i - 1] ?? 0); return { p: x.p, r: x.r, level: lv(H, rs, s) } });
    const f = curve(all, C.map(x => x.i), radii(all, C.map(x => x.i), o.hsr ? CAPH : CAP, scale(all[0][1])));
    edges.push({ line: f, off: Math.max(...q.map(x => { let d = Infinity; for (let j = 1; j < f.length; j++) d = Math.min(d, D(x, foot(x, f[j - 1], f[j]))); return d })) / scale(all[0][1]), a: i - 1, b: i, pis, from: sa, to: sb, tracks: count(c, sa, sb, o), limit: o.speed ? (v => v >= (o.hsr ? 320 : 999) ? 0 : v)(mode(c.v, sa, sb, .4) || c.top || 0) : 0, hsr: !!o.hsr });
  }
  /* 登録に合わせるとき：複々線のあいだに1区間だけ残った短い複線はうめ、1区間だけの短い複々線は複線にする */
  if (!+o.tracks) { const T = edges.map(e => e.tracks), km = e => e.to - e.from; edges.forEach((e, i) => { if (T[i] === 2 && T[i - 1] === 4 && T[i + 1] === 4 && km(e) < 2500) e.tracks = 4 }); const U = edges.map(e => e.tracks); edges.forEach((e, i) => { if (U[i] === 4 && U[i - 1] !== 4 && U[i + 1] !== 4 && km(e) < 2500) e.tracks = 2 }) }
  /* 単線の駅：ホームを2つにすると、ゲームがすれ違い用の線路を足す */
  const known = S.some(s => s.x); nodes.forEach((n, i) => { const near = edges.filter(e => e.a === i || e.b === i); n.faces = near.some(e => e.tracks > 1) || o.pass === 'all' || o.pass === 'auto' && (!known || S[i].x || !i || i === S.length - 1) ? 2 : 1 });
  const tight = edges.flatMap(e => e.pis.filter(p => p.r && p.r < 26)).length;
  /* 急な曲線が残ったら、そのとなりの駅のホームを5両までにして、もう一度だけ作る */
  if (tight && !opt.short) { const n = new Set(edges.filter(e => e.pis.some(p => p.r && p.r < 26)).flatMap(e => [S[e.a].name, S[e.b].name])); if (S.some(s => n.has(s.name) && s.len > 100)) { const P = plan(given, stops, { ...opt, short: n }, base); if (!P.tight) return P } }
  if (tight) warn.push(`急すぎる曲線が${tight}か所あり、その区間はゲームで置けないことがあります`);
  return { nodes, edges, tight, quad: o.quad, piece: +o.piece, warn, ends, levels: H, length: S[S.length - 1].s - S[0].s, from: S[0].s };
}
const lv = (H, rs, s) => { let v = null; for (const r of rs) { if (s <= r[0] + 5) { if (v == null) v = r[2] } else if (s >= r[1] - 5) v = r[3] } return v ?? H.at(s) };

/* ---- ゲームのセーブの形に書く（形式は公開されているソースコードで確かめた） ---- */
class W {
  constructor() { this.b = [] }
  u(v) { v = Math.round(v); while (v > 127) { this.b.push(v % 128 + 128); v = Math.floor(v / 128) } this.b.push(v) }
  i(v) { v = Math.round(v); this.u(v < 0 ? -2 * v - 1 : 2 * v) }
  s(t) { const e = new TextEncoder().encode(t); this.u(e.length); this.b.push(...e) }
  t(t) { for (const c of t) this.b.push(c.charCodeAt(0)) }
  f(v) { this.b.push(...new Uint8Array(new Float64Array([v]).buffer)) }
}
export const SAVE_LEVEL = 110, BODY = 17;
const mm = v => Math.round(v * 1000);
/* 読むほう。必要なのは線と駅の一覧だけで、路線や列車など残りはそのまま写す */
class Rd {
  constructor(b, i = 0) { this.b = b; this.i = i }
  u() { let v = 0, m = 1, c; do { if (this.i >= this.b.length) throw new Error('セーブデータが途中で切れています。'); c = this.b[this.i++]; v += (c & 127) * m; m *= 128 } while (c > 127); return v }
  n() { const v = this.u(); return v % 2 ? -(v + 1) / 2 : v / 2 }
}
const OLD = 'このセーブデータは古い形式です。ゲームで一度開いて保存してから、もう一度書き出してください。', NEWER = 'ゲームのセーブデータの形式が新しくなったため、このツールの更新が必要です。';
export function readNet(b) {
  const tag = String.fromCharCode(...b.slice(0, 4)); if (tag !== 'TWT7') throw new Error(/^TWT[4-6]$/.test(tag) ? OLD : NEWER);
  const r = new Rd(b, 20), body = r.u(), frame = r.u(); if (body < BODY || frame !== 2) throw new Error(OLD); if (body > BODY) throw new Error(NEWER);
  const right = r.u(), o = { b, right, pre: r.i, nodes: [], st: [], lastK: 0, lastA: 0, maxEnd: 0 };
  const part = f => { const n = r.u(), a = r.i; for (let i = 0; i < n; i++) f(i); return { n, a, z: r.i } };
  let x = 0, y = 0; o.N = part(() => { x += r.n(); y += r.n(); const l = r.n(); r.u(); o.nodes.push([x / 1000, y / 1000, l / 5]) }); o.x = x; o.y = y;
  let k = 0; o.S = part(() => { k += r.u(); r.u(); r.u(); const n = r.u(); o.st.push({ node: k, name: new TextDecoder().decode(b.subarray(r.i, r.i + n)) }); r.i += n; if (k >= o.nodes.length) throw new Error(NEWER) }); o.lastS = k;
  k = 0; o.P = part(() => { k += r.u(); const f = r.u(); if (f & 2) { r.u(); r.u(); r.u() } if (f & 4) r.u(); if (f & 8) r.u(); r.u(); if (k >= o.S.n) throw new Error(NEWER) }); o.lastK = k;
  const ls = r.i; for (let n = r.u(); n--;) for (let m = r.u(); m--;) r.u(); o.sets = [ls, r.i];
  let a = 0; o.edges = []; o.E = part(() => { const from = r.i;
    a += r.n(); const e = a + r.n(), f = r.u(), joined = f >> 8 & 1, built = f & 1; if (a < 0 || e < 0 || a >= o.nodes.length || e >= o.nodes.length || f >> 12) throw new Error(NEWER);
    const tr = []; for (let n = r.u(); n--;) { const v = r.u(), pur = v >> 2 & 3; if (pur === 1) r.u(); const at = r.i, j = joined ? r.u() : 0; const id = [256, 512].map(q => j & q ? r.u() : 0); o.maxEnd = Math.max(o.maxEnd, ...id); tr.push({ id, j, at, z: r.i, joined, way: v & 3 }); if (v & 16) { r.n(); for (let z = r.u(); z--;) { r.u(); r.u(); r.n(); r.u() } } }
    let px = Math.round(o.nodes[a][0] * 1000), py = Math.round(o.nodes[a][1] * 1000); const pi = []; for (let n = r.u(); n--;) { px += r.n(); py += r.n(); const q = r.u() / 1000; pi.push([px / 1000, py / 1000, r.n() / 5, q]) }
    o.edges.push({ a, b: e, at: from, built, tr, hsr: (f >> 5 & 7) === 1, p: [o.nodes[a], ...pi, o.nodes[e]] });
  }); o.lastA = a;
  o.rows = new Map(); o.C = part(() => { const at = r.i, node = r.u(), n0 = r.i; o.rows.set(node, { at, n0, n: r.u(), z: 0 }); r.i = n0; for (let n = r.u(); n--;) { o.maxEnd = Math.max(o.maxEnd, r.u(), r.u()) } });
  o.tail = r.i; o.at = new Map(); o.edges.forEach((e, i) => { for (const n of [e.a, e.b]) { if (!o.at.has(n)) o.at.set(n, []); o.at.get(n).push(i) } }); return o;
}
const blank = leftHand => { const w = new W(); w.t('TWT7'); w.f(140); w.f(38); w.u(BODY); w.u(2); w.u(leftHand ? 0 : 1); for (let i = 0; i < 7; i++) w.u(0); w.t('LUI1'); w.u(1); w.u(0); w.t('LBN1'); w.u(0); w.t('LEK1'); w.u(0); return new Uint8Array(w.b) };
/* 残りの部分に、区間ごとの最高速度（LPS1）を足す。場所がはっきり分からなければ足さない（null） */
const TAGS = 'LUI1 LNK1 LAU1 LHS1 LBS1 LBS2 LRT1 LGR1 LGL1 LOR1 LPH1 LSP1 LFR1 LFR2 LFR3 BLD1 LBD1 LBP1 LHO1 LMN1 LBH1 LOW1 LSL1 LPC1 LTW1 LPS1 LWE1 LOS1 LPD1 LHR1 LFZ1 LSN1 LFD1 LGN1 LRA1 LWP1 LFB1 LBR1 LBT1 LBQ1 LBO1 LBE1 LBA1 LBY1 LBK1 LAP1 LAF1 LOF1 LBN1 LMV1 LSJ1 LPX1 LPF1 LXS1 LRW1 LFC1 LMP1 LBO2 LEX1 LRW2 LTW2 LSS1 LPF2 LXS2 LTE1 LTE2 LRS1 LBZ1 LBL1 LKU1 LXD1 LLT1 LLG1 LPN1 LEK1 LES1 LWT1'.split(' '), LPS = TAGS.indexOf('LPS1');
/* 複線と複々線のさかい目を、駅の外の平らでまっすぐな所に置く。置けないときは、区間の全部を駅に合わせる */
function split(P, e, ta, tb) {
  const t = e.tracks, one = n => [{ a: 'a', b: 'b', tracks: n, pis: e.pis }], big = Math.max(t, ta, tb); if (big < 3) return one(t); if (ta === t && tb === t) return one(t);
  const A = P.nodes[e.a], Z = P.nodes[e.b], Q = [{ p: A.p, level: A.level }, ...e.pis, { p: Z.p, level: Z.level }], k = scale(A.p[1]), n = Q.length, L = [], tl = new Float64Array(n);
  for (let i = 1; i < n; i++) L.push(D(Q[i - 1].p, Q[i].p) / k);
  for (let i = 1; i < n - 1; i++) if (Q[i].r) { const a = Q[i - 1].p, b = Q[i].p, c = Q[i + 1].p, h = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]); tl[i] = Q[i].r * Math.tan(Math.abs(Math.atan2(Math.sin(h), Math.cos(h))) / 2) }
  const ends = [!e.a && !A.old, e.b === P.nodes.length - 1 && !Z.old], T = L.reduce((a, b) => a + b, 0), find = rev => { let s = 0; for (let j = 1; j < n; j++) { const i = rev ? n - j : j, l = L[i - 1], x = rev ? i : i - 1, y = rev ? i - 1 : i, from = Math.max(s + tl[x], (rev ? Z : A).len / (ends[rev ? 1 : 0] ? 1 : 2) + 45), to = s + l - tl[y]; if (s > T * .6) return null; if (Q[x].level === Q[y].level && to - from >= 50) { const at = from + 25 - s; return { i, p: lerp(Q[x].p, Q[y].p, at / l), level: Q[x].level, plain: 1 } } s += l } return null };
  const u = ta !== t ? find(false) : null, v = tb !== t ? find(true) : null; if (ta !== t && !u || tb !== t && !v || u && v && u.i > v.i) return one(ta !== t && P.nodes[e.a].old ? ta : tb !== t && P.nodes[e.b].old ? tb : big);
  if (u && v && u.i === v.i && D(u.p, Q[u.i - 1].p) + 60 * k > D(v.p, Q[u.i - 1].p)) return one(big);
  const o = [], cut = (a, b, tr, i, j) => o.push({ a, b, tracks: tr, pis: e.pis.slice(i, j) }), i = u ? u.i - 1 : 0, j = v ? v.i - 1 : e.pis.length;
  if (u) cut('a', u, ta, 0, i); cut(u || 'a', v || 'b', t, i, j); if (v) cut(v, 'b', tb, j); return o;
}
/* 線路を約 piece m ごとに区切る。区切りは、平らでまっすぐな所に置く（形は変わらない）。ゲームで一部だけ消したり直したりしやすくなる */
function chop(P, e, parts, piece) {
  if (!(piece > 0)) return parts; const A = P.nodes[e.a], Z = P.nodes[e.b], k = scale(A.p[1]), out = [];
  for (const x of parts) {
    const a = x.a === 'a' ? A : x.a, b = x.b === 'b' ? Z : x.b, Q = [a, ...x.pis, b], n = Q.length, L = [0], tl = new Float64Array(n);
    for (let i = 1; i < n; i++) L.push(D(Q[i - 1].p, Q[i].p) / k);
    for (let i = 1; i < n - 1; i++) if (Q[i].r) { const u = Q[i - 1].p, v = Q[i].p, w = Q[i + 1].p, h = Math.atan2(w[1] - v[1], w[0] - v[0]) - Math.atan2(v[1] - u[1], v[0] - u[0]); tl[i] = Q[i].r * Math.tan(Math.abs(Math.atan2(Math.sin(h), Math.cos(h))) / 2) }
    const T = L.reduce((p, q) => p + q, 0), lo = x.a === 'a' ? A.len + 45 : 60, hi = T - (x.b === 'b' ? Z.len + 45 : 60), m = Math.max(1, Math.round(T / piece)), step = T / m, at = [];
    if (m > 1) { let s = 0, last = 0; for (let i = 1; i < n; i++) { const f = Math.max(s + tl[i - 1] + 6, lo), g = Math.min(s + L[i] - tl[i] - 6, hi); if (Q[i - 1].level === Q[i].level) while (g >= f) { /* 次の区切りの目標に近い所。この直線で届かず、次まで待つと長くなりすぎるときは、直線の終わりに置く */
      const want = last + step, c = want <= g ? Math.max(f, want) : g; if (c - last < step * .6 || T - c < step * .4) break; at.push({ i, s: c - s, l: L[i] }); last = c } s += L[i] } }
    let from = x.a, j = 0; for (const c of at) { const q = { p: lerp(Q[c.i - 1].p, Q[c.i].p, c.s / c.l), level: Q[c.i].level, plain: 1 }; out.push({ a: from, b: q, tracks: x.tracks, pis: x.pis.slice(j, c.i - 1) }); from = q; j = c.i - 1 }
    out.push({ a: from, b: x.b, tracks: x.tracks, pis: x.pis.slice(j) });
  }
  return out;
}
/* LPX1：3つ目からのホーム */
function platforms(tail, add) {
  if (!add.length) return tail; const at = [], T = TAGS.indexOf('LPX1');
  for (let i = 0; i + 4 <= tail.length; i++) { const c = tail[i]; if (c !== 76 && c !== 66) continue; const k = TAGS.indexOf(String.fromCharCode(c, tail[i + 1], tail[i + 2], tail[i + 3])); if (k >= 0) at.push([k, i]) }
  if (!at.length || at.some((a, i) => i && a[0] <= at[i - 1][0])) throw new Error('このセーブデータには複々線を足せませんでした。「線路の数」を複線にしてください。');
  const has = at.find(a => a[0] === T), nx = at.find(a => a[0] > T), w = new W(); let i = nx ? nx[1] : tail.length, j = i; w.t('LPX1');
  if (has) { const r = new Rd(tail, has[1] + 4), n = r.u(), a = r.i; for (let k = 0; k < n; k++) { r.u(); for (let m = 3 * r.u(); m--;) r.u() } w.u(n + add.length); for (let k = a; k < r.i; k++) w.b.push(tail[k]); i = has[1]; j = r.i } else w.u(add.length);
  for (const x of add) for (const v of x) w.u(v); const o = new Uint8Array(i + w.b.length + tail.length - j); o.set(tail.subarray(0, i)); o.set(w.b, i); o.set(tail.subarray(j), i + w.b.length); return o;
}
function limits(tail, add) {
  if (!add.length) return tail; const at = [];
  for (let i = 0; i + 4 <= tail.length; i++) { const c = tail[i]; if (c !== 76 && c !== 66) continue; const k = TAGS.indexOf(String.fromCharCode(c, tail[i + 1], tail[i + 2], tail[i + 3])); if (k >= 0) at.push([k, i]) }
  if (!at.length || at.some((a, i) => i && a[0] <= at[i - 1][0])) return null;
  const has = at.find(a => a[0] === LPS), w = new W(), put = (i, j) => { const o = new Uint8Array(i + w.b.length + tail.length - j); o.set(tail.subarray(0, i)); o.set(w.b, i); o.set(tail.subarray(j), i + w.b.length); return o };
  if (!has) { const nx = at.find(a => a[0] > LPS); if (!nx) return null; w.t('LPS1'); w.u(add.length); for (const [i, v] of add) { w.u(i); w.u(v) } return put(nx[1], nx[1]) }
  const r = new Rd(tail, has[1] + 4), n = r.u(), a = r.i; for (let i = 0; i < 2 * n; i++) r.u(); const nx = at.find(a => a[0] > LPS); if (r.i !== (nx ? nx[1] : tail.length)) return null;
  w.t('LPS1'); w.u(n + add.length); for (let i = a; i < r.i; i++) w.b.push(tail[i]); for (const [i, v] of add) { w.u(i); w.u(v) } return put(has[1], r.i);
}
/* 計画（いくつでも）を、今のセーブの線と駅のうしろに足す。base がなければ空のゲームに足す */
export function encode(plans, base = null, { leftHand = true } = {}) {
  const B = readNet(base || blank(leftHand)), out = [], left = !B.right, warn = [];
  const sec = (S, n, f) => { const w = new W(); w.u(S.n + n); out.push(new Uint8Array(w.b), ...(S.raw || [B.b.subarray(S.a, S.z)])); const v = new W(); f(v); out.push(new Uint8Array(v.b)) };
  const N = [], E = [], J = [], late = [], more4 = []; let end = B.maxEnd;
  /* 線路の並び（向き）。1：始点から終点へ、2：逆、0：両方。左側通行の複線は [1,2] */
  const ways = (n, quad) => (n === 1 ? [0] : n === 2 ? [1, 2] : quad === 'line' ? [1, 2, 1, 2] : [1, 1, 2, 2]).map(w => left || !w ? w : 3 - w), turn = w => w === 1 ? 2 : w === 2 ? 1 : w;
  /* 線路どうしのつなぎ。同じ本数なら並びの順、ちがうときは同じ向きの線路どうし */
  const pair = (n, a, b, wa, wb) => J.push([n, a.length === b.length ? a.map((t, k) => [t, b[k]]) : a.flatMap((t, i) => b.map((q, k) => [!wa[i] || !wb[k] || wa[i] === wb[k], t, q])).filter(x => x[0]).map(x => x.slice(1))]);
  for (const P of plans) {
    const fresh = P.nodes.filter(q => !q.old), idx = new Map(); for (const q of fresh) { idx.set(q, B.N.n + N.length); N.push(q) }
    const no = i => P.nodes[i].old ? P.nodes[i].old.node : idx.get(P.nodes[i]), Z = P.edges.length - 1, f = P.nodes[0].old, z = P.nodes[Z + 1].old, quad = P.quad;
    /* 駅の線路の数。複々線がとなりにある駅は4本。つなぐ先のある駅は、つなぐ先に合わせる */
    const want = P.nodes.map((q, i) => q.old ? q.old.tr.length : Math.max(P.edges[i - 1]?.tracks || 0, P.edges[i]?.tracks || 0)), L = [];
    /* さかい目を置けずに区間の全部を複々線にしたら、その先の駅も4本にそろえる */
    let cuts; for (let again = true; again;) { again = false; cuts = P.edges.map((e, i) => split(P, e, want[i], want[i + 1])); cuts.forEach((c, i) => { for (const [k, x] of [[i, c[0]], [i + 1, c[c.length - 1]]]) if (!P.nodes[k].old && x.tracks > 2 && want[k] < x.tracks) { want[k] = x.tracks; again = true } }) }
    P.edges.forEach((e, i) => { for (const x of chop(P, e, cuts[i], P.piece)) { const at = q => q === 'a' ? no(i) : q === 'b' ? no(i + 1) : (idx.has(q) || (idx.set(q, B.N.n + N.length), N.push(q)), idx.get(q)); L.push({ ...e, ...x, a: at(x.a), b: at(x.b), A: x.a === 'a' ? P.nodes[i] : x.a, ends: Array.from({ length: x.tracks }, () => [++end, ++end]), ways: ways(x.tracks, quad), at0: x.a === 'a' ? P.nodes[i] : null, at1: x.b === 'b' ? P.nodes[i + 1] : null }) } });
    L.forEach((e, k) => { const n = B.E.n + E.length; E.push(e); if (e.tracks > 2) { if (e.at0 && !e.at0.old && !e.at0.home) e.at0.home = n + 1; if (e.at1 && !e.at1.old && !e.at1.home) e.at1.home = n + 1 } if (k) { const p = L[k - 1]; pair(e.a, p.ends.map(t => t[1]), e.ends.map(t => t[0]), p.ways, e.ways) } });
    /* 今ある線路とのつながり。向きが逆の線は、並びも逆になる */
    const y = L[L.length - 1]; if (f) late.push([f.node, f, L[0].ends.map(t => t[0]), L[0].ways]); if (z) late.push([z.node, y.ends.map(t => t[1]), z, y.ways]);
  }
  /* つなぎ先の線路の端に番号がなければ、新しく付ける */
  const fix = new Map(), idOf = o => o.tr.map(t => { if (t.id[o.end]) return t.id[o.end]; if (!fix.has(t)) fix.set(t, [...t.id]); const f = fix.get(t); return f[o.end] ||= ++end });
  for (const [n, a, b, w] of late) { const o = a.tr ? a : b, id = idOf(o), v = o.tr.map(t => t.way), back = a.tr ? !a.end : !!b.end, I = back ? [...id].reverse() : id, V = back ? v.reverse().map(turn) : v; a.tr ? pair(n, I, b, V, w) : pair(n, a, I, w, V) }
  if (fix.size) { const src = B.b.subarray(B.E.a, B.E.z), w = []; let i = 0; for (const [t, id] of [...fix].sort((a, b) => a[0].at - b[0].at)) { const v = new W(); v.u(t.j | (id[0] ? 256 : 0) | (id[1] ? 512 : 0)); for (const x of id) if (x) v.u(x); w.push(src.subarray(i, t.at - B.E.a), new Uint8Array(v.b)); i = t.z - B.E.a } w.push(src.subarray(i)); B.E.raw = w }
  out.push(B.b.subarray(0, B.pre));
  sec(B.N, N.length, w => { let { x, y } = B; for (const q of N) { const a = mm(q.p[0]), b = mm(q.p[1]); w.i(a - x); w.i(b - y); x = a; y = b; w.i(q.level * 5); w.u(0) } });
  const stop = N.map((q, i) => [q, i]).filter(x => !x[0].plain);
  sec(B.S, stop.length, w => { let k = B.lastS; stop.forEach(([q, i]) => { w.u(B.N.n + i - k); k = B.N.n + i; w.u(4); w.u(0); w.s(q.name) }) });
  /* ホーム。複々線の駅は、線路ごとに4つ（3つ目からは LPX1 に書く） */
  sec(B.P, stop.reduce((a, [q]) => a + (q.home ? 2 : q.faces), 0), w => { let k = B.lastK; stop.forEach(([q], i) => { w.u(B.S.n + i - k); k = B.S.n + i; const n = q.home ? 2 : q.faces; for (let f = 0; f < n; f++) { if (f) w.u(0); w.u(f | (q.home ? 2 : 0)); if (q.home) { w.u(q.home); w.u(f); w.u(0) } w.u(q.len) } }) });
  for (const [q, i] of stop) if (q.home) more4.push([B.N.n + i, 2, q.home, 2, 0, q.home, 3, 0]);
  out.push(B.b.subarray(...B.sets));
  sec(B.E, E.length, w => { let pa = B.lastA; for (const e of E) {
    w.i(e.a - pa); w.i(e.b - e.a); pa = e.a; w.u((e.hsr ? 32 : 0) | 256); w.u(e.tracks);
    /* 線路ごとに、向きと、両はしの番号 */
    const mate = e.tracks === 1 ? [0] : e.tracks === 2 ? [1, 0] : e.ways[0] === e.ways[1] ? [3, 2, 1, 0] : [1, 0, 3, 2];
    e.ways.forEach((v, k) => { w.u(mate[k] + 1 << 5 | v); w.u(768); w.u(e.ends[k][0]); w.u(e.ends[k][1]) });
    w.u(e.pis.length); let x = mm(e.A.p[0]), y = mm(e.A.p[1]); for (const p of e.pis) { const a = mm(p.p[0]), b = mm(p.p[1]); w.i(a - x); w.i(b - y); x = a; y = b; w.u(mm(p.r || 0)); w.i(p.level * 5) }
  } });
  /* もうつながりのある駅（枝分かれ）は、その行に書き足す */
  const more = new Map(); for (let i = J.length - 1; i >= 0; i--) if (B.rows.has(J[i][0])) { const [n, q] = J.splice(i, 1)[0]; more.set(n, [...(more.get(n) || []), ...q]) }
  if (more.size) { const w = []; let i = B.C.a; for (const [n, q] of [...more].sort((a, b) => B.rows.get(a[0]).at - B.rows.get(b[0]).at)) { const t = B.rows.get(n), r = new Rd(B.b, t.n0); r.u(); const body = r.i; for (let m = 0; m < 2 * t.n; m++) r.u(); const v = new W(), x = new W(); v.u(t.n + q.length); for (const [a, b] of q) { x.u(a); x.u(b) } w.push(B.b.subarray(i, t.n0), new Uint8Array(v.b), B.b.subarray(body, r.i), new Uint8Array(x.b)); i = r.i } w.push(B.b.subarray(i, B.C.z)); B.C.raw = w }
  sec(B.C, J.length, w => { for (const [i, q] of J) { w.u(i); w.u(q.length); for (const [a, b] of q) { w.u(a); w.u(b) } } });
  const tail = platforms(B.b.subarray(B.tail), more4), lim = limits(tail, E.map((e, i) => [B.E.n + i, e.limit]).filter(e => e[1])); if (!lim) warn.push('最高速度は入れられませんでした'); out.push(lim || tail);
  const all = new Uint8Array(out.reduce((a, x) => a + x.length, 0)); let i = 0; for (const x of out) { all.set(x, i); i += x.length } all.warn = warn; return all;
}
/* 計画の線が、今ある駅や線路と重なる所 */
/* 今ある線路と、同じくらいの高さで交わる所（平面交差）の数 */
export function clash(plan, base) {
  let track = 0; if (base) for (const e of plan.edges) { const p = e.line, s = measure(p), L = s[s.length - 1] || 1; for (const [x, h] of crosses({ p, s }, base)) if (Math.abs(plan.levels.at(e.from + (e.to - e.from) * x / L) - h) < .99) track++ }
  return { track };
}
/* ファイル全体を読む */
export async function open(file) {
  let b = file; if (b[0] === 31 && b[1] === 139) { try { b = new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()) } catch { throw new Error('このファイルは壊れているため、読み込めませんでした。') } }
  if (String.fromCharCode(...b.slice(0, 4)) !== 'TWG1') throw new Error('このファイルはtrainsworldのセーブデータではありません。');
  const n = new DataView(b.buffer, b.byteOffset).getUint32(4, true); let header; try { header = JSON.parse(new TextDecoder().decode(b.subarray(8, 8 + n))) } catch { throw new Error('このファイルは壊れているため、読み込めませんでした。') }
  if (header.format !== 1) throw new Error(NEWER); if ((header.level || 0) < SAVE_LEVEL - 16) throw new Error(OLD);
  const net = b.slice(8 + n); return { header, net, info: readNet(net) };
}
/* 種類は「ふつう」か「サンドボックス」。どちらでも改造の印を付ける（ゲームの決まりで、ランキングには載らない） */
export function save(net, header = null, mode = 'sandbox') {
  const h = new TextEncoder().encode(JSON.stringify({ ...(header || { game: 'anitabuilder', format: 1, city: 'nyc', region: 'northeast', level: 108, clock: 86400 + 7 * 3600, cash: 10000, ledger: [] }), mode, modded: [...new Set([...(header?.modded || []), 'rail-blueprint'])] }));
  const o = new Uint8Array(8 + h.length + net.length); o.set([84, 87, 71, 49]); new DataView(o.buffer).setUint32(4, h.length, true); o.set(h, 8); o.set(net, 8 + h.length); return o;
}
export const gzip = async b => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
/* 最後の n 本の線と、その線だけの駅を取りのぞく（tools/strip.mjs 用） */
export function strip(b, n) {
  const B = readNet(b), keep = B.E.n - n, used = new Set(B.edges.slice(0, keep).flatMap(e => [e.a, e.b])), gone = B.edges.slice(keep); if (gone.some(e => e.built)) throw new Error('建設済みの線がふくまれています。');
  let N = B.N.n; while (N && !used.has(N - 1)) N--; if (gone.some(e => [e.a, e.b].some(v => v < N && !used.has(v)))) throw new Error('取りのぞけません。');
  const K = B.st.filter(s => s.node < N).length, lim = N; const out = [B.b.subarray(0, B.pre)], put = (c, a, z) => { const w = new W(); w.u(c); out.push(new Uint8Array(w.b), B.b.subarray(a, z)) };
  const cut = (S, c, f) => { const r = new Rd(B.b, S.a); let i = 0, k = 0; for (; i < S.n; i++) { const at = r.i; if (!f(r, i)) { r.i = at; break } } put(i, S.a, r.i); return i };
  cut(B.N, 0, (r, i) => { if (i >= lim) return false; r.n(); r.n(); r.n(); r.u(); return true });
  cut(B.S, 0, (r, i) => { if (i >= K) return false; r.u(); r.u(); r.u(); const z = r.u(); r.i += z; return true });
  let k = 0; cut(B.P, 0, r => { k += r.u(); if (k >= K) return false; const f = r.u(); if (f & 2) { r.u(); r.u(); r.u() } if (f & 4) r.u(); if (f & 8) r.u(); r.u(); return true });
  out.push(B.b.subarray(...B.sets)); put(keep, B.E.a, B.edges[keep].at);
  k = 0; const live = new Set(B.edges.slice(0, keep).flatMap(e => e.tr.flatMap(t => t.id))); let bad = 0;
  { const r = new Rd(B.b, B.C.a), w = new W(); let c = 0, last = 0; const rows = []; for (let i = 0; i < B.C.n; i++) { const at = r.i, node = r.u(), q = []; for (let m = r.u(); m--;) q.push([r.u(), r.u()]); if (q.every(p => p.every(v => live.has(v)))) rows.push([at, r.i]); else c++ } w.u(rows.length); out.push(new Uint8Array(w.b), ...rows.map(v => B.b.subarray(...v))); void c; void last; void bad }
  /* 最高速度の一覧（LPS1）から、なくなった線の分を消す */
  let tail = B.b.subarray(B.tail); for (let i = 0; i + 4 <= tail.length; i++) if (String.fromCharCode(...tail.subarray(i, i + 4)) === 'LPS1') { const r = new Rd(tail, i + 4), m = r.u(), w = new W(), v = []; for (let j = 0; j < m; j++) v.push([r.u(), r.u()]); const q = v.filter(x => x[0] < keep); if (q.length) { w.t('LPS1'); w.u(q.length); for (const x of q) { w.u(x[0]); w.u(x[1]) } } const z = tail.subarray(r.i), t = new Uint8Array(i + w.b.length + z.length); t.set(tail.subarray(0, i)); t.set(w.b, i); t.set(z, i + w.b.length); tail = t; break }
  out.push(tail); const all = new Uint8Array(out.reduce((a, x) => a + x.length, 0)); let i = 0; for (const x of out) { all.set(x, i); i += x.length } return all;
}
