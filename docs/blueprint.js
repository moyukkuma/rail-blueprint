/* 鉄道路線図マップの線と駅を、ゲームで「計画」として開けるファイルに変える。
   画面には触らない。ブラウザでも Node でも動く（tools/make.mjs）。 */
import { through, pin, MERGE, same as alike } from './through.js?6';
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
  /* 地図のデータの「始めから何m」は 1度＝111320m で測ってある。長い線でずれないように、こちらの測り方に直す */
  const P = parts.map(q => {
    const p = q.c.map(merc), s = measure(p); let m = 0; for (let i = 1; i < q.c.length; i++) m += Math.hypot((q.c[i][0] - q.c[i - 1][0]) * Math.cos(q.c[i - 1][1] * rad), q.c[i][1] - q.c[i - 1][1]) * 111320;
    const f = m > 0 ? s[s.length - 1] / m : 1, iv = v => v?.map(([a, b, ...z]) => [a * f, b * f, ...z]), pt = v => v?.map(([a, ...z]) => [a * f, ...z]); return { p, s, q: { ...q, k: iv(q.k), v: iv(q.v), n: iv(q.n), x: pt(q.x), w: pt(q.w) } };
  }).filter(c => c.p.length > 1 && c.s[c.s.length - 1] > 1);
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
  const p = [], k = [], v = [], n = [], x = [], xw = []; let base = 0, known = 0, top = 0, plan = 0;
  for (const [, , i, a, b] of legs) {
    if (i < 0) continue;
    const c = P[i], lo = Math.min(a, b), hi = Math.max(a, b), g = between(c, lo, hi); if (b < a) g.reverse();
    if (p.length) base += D(p[p.length - 1], g[0]) / scale(g[0][1]);
    const f = (x, y) => { const s = Math.max(lo, x), e = Math.min(hi, y); return e <= s ? null : a < b ? [base + s - a, base + e - a] : [base + a - e, base + a - s] };
    for (const [x, y, t, z] of c.q.k || []) { const r = f(x, y); if (r) k.push([...r, t, z]) }
    for (const [x, y, z] of c.q.v || []) { const r = f(x, y); if (r) v.push([...r, z]) }
    for (const [x, y, z] of c.q.n || []) { const r = f(x, y); if (r) n.push([...r, z]) }
    for (const [m, ...z] of c.q.x || []) if (m >= lo && m <= hi) x.push([a < b ? base + m - a : base + a - m, ...z]);
    for (const [m, kind] of c.q.w || []) if (m >= lo && m <= hi) xw.push([a < b ? base + m - a : base + a - m, kind]);
    if (c.q.u) top = Math.max(top, c.q.u); if (c.q.q) plan = Math.max(plan, c.q.q);
    known += (hi - lo) * (c.q.m || 0); base += hi - lo;
    for (const q of g) if (!p.length || D(p[p.length - 1], q) > .5) p.push(q);
  }
  return p.length > 1 ? despike({ p, s: measure(p), k, v, n, x, w: xw, known: known / base, top, plan }) : null;
}
/* 地図の線が、途中で行き止まりまで行って同じ所を戻っているとき、その往復を取りのぞく */
function despike(c) {
  for (let g = 0; g < 20; g++) {
    const L = c.s[c.s.length - 1], { p, s } = c; let hit = null;
    for (let m = 25; m < L - 25 && !hit; m += 10) {
      const k = scale(at(c, m)[1]), gap = d => D(at(c, m - d), at(c, m + d)) / k; if (gap(20) > 16) continue;
      /* 先たんから両がわへ同じだけ進み、はなれるまでの長さ */
      let d = 20; while (d < 1500 && m - d - 5 > 0 && m + d + 5 < L && gap(d + 5) < Math.max(16, d * .3)) d += 5; hit = [m - d, m + d];
    }
    if (!hit) return c; const [a, b] = hit, f = m => m <= a ? m : m >= b ? m - b + a : a, iv = v => v.map(([x, y, ...z]) => [f(x), f(y), ...z]).filter(v => v[1] > v[0]), pt = v => v.filter(([m]) => m <= a || m >= b).map(([m, ...z]) => [f(m), ...z]), q = [...between(c, 0, a), ...between(c, b, L).slice(1)];
    c = { ...c, p: q, s: measure(q), k: iv(c.k), v: iv(c.v), n: iv(c.n), x: pt(c.x), w: pt(c.w) };
  }
  return c;
}
/* 駅に、ホームの並び（geo の y）を付ける */
export const faces = (st, y, line) => st.map(s => { const ll = pin(line, s.name); return ll || y?.[s.name] ? { ...s, ...(ll ? { ll } : {}), ...(y?.[s.name] ? { y: y[s.name] } : {}) } : s });
/* 廃止された線をのぞいた線のつながり */
export const alive = net => ({ P: net.P.filter(c => c.q.s !== 'abolished'), cuts: net.cuts.filter((_, i) => net.P[i].q.s !== 'abolished') });
/* 廃止された駅のうち、いまも列車が走る線の上にあるもの（廃線の駅と分ける）に old を付ける */
export const mark = (net, st) => { const P = alive(net).P; return st.map(s => s.status === 'abolished' && P.some(c => near(c, merc(s.ll))[0] <= 100) ? { ...s, old: 1 } : s) };
/* 駅を、線の上の順番にならべる */
export function along(c, stations) {
  const m = new Map(), L = c.s[c.s.length - 1];
  for (const st of stations) { const [d, s] = near(c, merc(st.ll)); if (d > OFF) continue; const o = m.get(st.name); if (!o || d < o.d) m.set(st.name, { name: st.name, x: st.exchange, c: st.c, y: st.y, d, s: Math.max(0, Math.min(L, s)) }) }
  return [...m.values()].sort((a, b) => a.s - b.s);
}

/* ---- 全線：1つの路線の全部の駅を通る区間の並びを作る ----
   となりどうしの駅の組を線のつながりから求め、分かれる駅ではまっすぐな向きどうしを1本にして、長い順に並べる */
export function whole(net, stations, dead = false, old = dead) {   // dead：廃止された区間も入れる。old：廃止された駅（今も線がある所）も置く
  const sub = dead ? net : alive(net), P = sub.P, cuts = sub.cuts.map(c => new Set(c)), S = [], lost = [];
  for (const st of stations) {
    if (st.status === 'abolished' && !(st.old ? old : dead)) continue; let q = merc(st.ll); if (S.some(x => x.name === st.name && D(x.q, q) / scale(q[1]) < 400)) continue;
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
  const back = c => { const L = c.s[c.s.length - 1]; for (let s = 60; s < L - 60; s += 30) { const a = at(c, s - 60), b = at(c, s), d = at(c, s + 60); if ((b[0] - a[0]) * (d[0] - b[0]) + (b[1] - a[1]) * (d[1] - b[1]) < -.2 * D(a, b) * D(b, d)) return true } for (let s = 25; s < L - 25; s += 10) { const a = at(c, s - 25), b = at(c, s), d = at(c, s + 25); if ((b[0] - a[0]) * (d[0] - b[0]) + (b[1] - a[1]) * (d[1] - b[1]) < -.5 * D(a, b) * D(b, d)) return true } return false };
  E = E.filter(e => (e.c = route(sub, S[e[0]].ll, S[e[1]].ll)) && !back(e.c));
  /* 途中の駅を飛ばす線（貨物線や上下で分かれた線）は、駅を通る道があれば使わない */
  E.sort((a, b) => a[2] - b[2]); for (const e of E) { const lim = e[2] * 1.35 + 150, d = new Map([[e[0], 0]]), q = [e[0]]; let hit = false; while (q.length && !hit) { let k = 0; for (let j = 1; j < q.length; j++) if (d.get(q[j]) < d.get(q[k])) k = j; const u = q.splice(k, 1)[0]; for (const f of N[u]) { const w = f[0] === u ? f[1] : f[0], x = d.get(u) + f[2]; if (x > lim || x >= (d.get(w) ?? Infinity)) continue; if (w === e[1]) { hit = true; break } d.set(w, x); q.push(w) } } if (!hit) { N[e[0]].push(e); N[e[1]].push(e) } else e.cut = 1 }
  E = E.filter(e => !e.cut);
  /* 駅ごとに、まっすぐつながる2本を組にする */
  const dir = (e, i, far = 400) => { const L = e.c.s[e.c.s.length - 1], m = Math.min(far, L / 2), a = at(e.c, e[0] === i ? 0 : L), b = at(e.c, e[0] === i ? m : L - m), l = D(a, b) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l] }, mate = S.map(() => new Map());
  S.forEach((_, i) => { const M = E.filter(e => e[0] === i || e[1] === i).map(e => [e, dir(e, i)]), Q = []; for (let a = 0; a < M.length; a++) for (let b = 0; b < a; b++) Q.push([M[a][1][0] * M[b][1][0] + M[a][1][1] * M[b][1][1], M[a][0], M[b][0]]); for (const [d, a, b] of Q.sort((x, y) => x[0] - y[0])) if (d < -.3 && !mate[i].has(a) && !mate[i].has(b)) { mate[i].set(a, b); mate[i].set(b, a) }
    /* 残りが2本だけなら、駅のすぐ先で急に曲がっていても、折り返しでないかぎり1本の線とみなす */
    const rest = M.filter(m => !mate[i].has(m[0])).map(m => m[0]); if (rest.length === 2) { const [a, b] = rest, dot = m => { const u = dir(a, i, m), v = dir(b, i, m); return u[0] * v[0] + u[1] * v[1] }; if (Math.min(dot(60), dot(150)) < .1) { mate[i].set(a, b); mate[i].set(b, a) } } });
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
  const add = (s, x, end, via) => {
    const e = base.edges[x], node = end ? e.b : e.a, q = base.nodes[node], here = base.nodes[s.node], d = D(here, p) / scale(p[1]), es = base.at.get(node); if (!Number.isInteger(q[2]) || e.a === e.b || !e.tr.every(t => t.joined)) return;
    const z = end ? e.p[e.p.length - 2] : e.p[1], l = D(z, q); if (l < 1) return;
    const out = [(q[0] - z[0]) / l, (q[1] - z[1]) / l], dot = (out[0] * dir[0] + out[1] * dir[1]) / l0, branch = es.length > 1; if (dot < .1) return;
    const f = follows(base, s.node, o.line || [], via); if (dot < (st.to && through(st.name, f.name, st.to) ? branch ? .4 : .1 : branch ? .7 : .5)) return; r.push({ d, dot, branch, node, st: s.node, far: s.inner ? D(here, q) / scale(q[1]) : 0, p: [q[0], q[1]], level: q[2], out, end, x, tr: e.tr, name: s.name, next: f.name || '', hsr: !!e.hsr, mine: !branch && s.name === st.name && !!e.hsr === !!o.hsr && f.on, key: s.name + '|' + (f.name || '') + (branch ? '|枝' : '') });
  };
  for (const s of base.st) {
    const q = base.nodes[s.node]; if (D(q, p) / scale(p[1]) > 600) continue;
    if (!s.inner) { for (const x of base.at.get(s.node) || []) add(s, x, base.edges[x].b === s.node ? 1 : 0, [s.node, x]); continue }
    /* 線路の途中の駅は、駅からまっすぐ先にある線路のはしにつなぐ */
    const e = base.edges[s.on]; for (const end of [0, 1]) { const m = end ? e.b : e.a, t = base.nodes[m], z = end ? e.p[e.p.length - 2] : e.p[1], far = D(q, t) / scale(q[1]), l = D(z, t) || 1, w = D(q, t) || 1; if (base.stop.has(m) || far > s.len / 2 + 450 || ((t[0] - z[0]) * (t[0] - q[0]) + (t[1] - z[1]) * (t[1] - q[1])) / l / w < .999) continue; const back = (base.nb.get(s.node) || []).findIndex(x => x[0] === m); add(s, s.on, end, [s.node, null, back]) }
  }
  return r.sort((a, b) => a.d - b.d || b.dot - a.dot);
}
/* その線路の先にある次の駅が、これから足す路線の駅でもあるか。東京で東北新幹線と東海道新幹線をつなげないための判定。
   via：[駅, たどる線路] か、[駅, null, たどらないほうの番号] */
function follows(base, node, line, via) {
  const seen = new Set([node]), q = [node], name = n => base.st.find(s => s.node === n).name;
  while (q.length) { const n = q.pop(), L = base.nb.get(n) || []; for (let k = 0; k < L.length; k++) { const [m, i] = L[k]; if (n === node && (via[1] != null ? i !== via[1] : k === via[2])) continue; if (seen.has(m)) continue; seen.add(m); if (!base.stop.has(m)) { q.push(m); continue } const p = base.nodes[m], w = name(m); return { name: w, on: line.some(s => s.name === w && D(merc(s.ll), p) / scale(p[1]) < 400) } } }
  return {};
}
/* 2つの駅が、ほかの駅をはさまずに、線 c に沿った線路でつながっているか */
function linked(base, a, b, c, o) { const seen = new Set([a]), q = [a]; while (q.length) { const n = q.pop(); for (const [m, i] of base.nb.get(n) || []) { if (seen.has(m)) continue; const e = base.edges[i]; if (!!e.hsr !== !!o.hsr) continue; const j = e.p.length, h = lerp(e.p[(j - 1) >> 1], e.p[j >> 1], .5); if (near(c, h)[0] > 160) continue; if (m === b) return true; if (!base.stop.has(m)) { seen.add(m); q.push(m) } } } return false }
/* 駅から、ほかの駅へつながる向きの数 */
function ways2(base, a) { let k = 0; for (const [m0] of base.nb.get(a) || []) { const seen = new Set([a, m0]), q = [m0]; let hit = base.stop.has(m0); while (q.length && !hit) for (const [m] of base.nb.get(q.pop()) || []) { if (seen.has(m)) continue; seen.add(m); if (base.stop.has(m)) { hit = true; break } q.push(m) } if (hit) k++ } return k }

/* ---- 今ある線路と並ぶ区間は、横にずらす ---- */
/* 地図では、山手線と京浜東北線のように別々の線路でも同じ位置に描かれていることがある。
   新しい線を25mごとに見て、同じ向きに走る今の線路から SIDE m 以上はなれるように、少しずつ横へ寄せる */
const SIDE = 30, FAR = 150, SAMPLE = 25, XS = 2.5;
function smooth(e) {
  if (e.sm) return e.sm; const p = e.p, k = scale(p[0][1]), I = p.map((_, i) => i), th = p.map((b, j) => { if (!j || j === p.length - 1) return 0; const a = p[j - 1], c = p[j + 1], t = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]); return Math.abs(Math.atan2(Math.sin(t), Math.cos(t))) });
  const tl = p.map((b, j) => !th[j] || !(b[3] > 0) ? 0 : Math.min(b[3] * Math.tan(th[j] / 2), D(p[j - 1], b) / k * .5, D(b, p[j + 1]) / k * .5)); return e.sm = curve(p, I, { tl, th });
}
/* 今ある線路 e の、点 q にいちばん近い所の高さ */
function height(e, q) { let b = null; for (let i = 1; i < e.p.length; i++) { const u = e.p[i - 1], v = e.p[i], f = foot(q, u, v), d = D(q, f); if (!b || d < b[0]) b = [d, u[2] + (v[2] - u[2]) * (D(u, f) / (D(u, v) || 1))] } return b[1] }
function beside(c, base, S) {
  const L = c.s[c.s.length - 1], N = Math.max(2, Math.ceil(L / SAMPLE)), ds = L / N, skip = new Set(); for (const s of S) if (s.old) for (const i of base.at.get(s.old.node) || []) skip.add(i);
  const G = 400, grid = new Map(), key = (x, y) => x + ',' + y, P = []; for (let i = 0; i <= N; i++) P.push(at(c, i * ds));
  const want = new Set(); for (const p of P) for (let x = -1; x < 2; x++) for (let y = -1; y < 2; y++) want.add(key(Math.floor(p[0] / G) + x, Math.floor(p[1] / G) + y));
  base.edges.forEach((e, i) => { if (skip.has(i)) return; const p = smooth(e); for (let j = 1; j < p.length; j++) { const a = p[j - 1], b = p[j], n = Math.max(1, Math.ceil(D(a, b) / (G / 2))), seen = new Set(); for (let m = 0; m <= n; m++) { const q = lerp(a, b, m / n), k = key(Math.floor(q[0] / G), Math.floor(q[1] / G)); if (seen.has(k) || !want.has(k)) continue; seen.add(k); if (!grid.has(k)) grid.set(k, []); grid.get(k).push([a, b, e]) } } });
  if (!grid.size) return null;
  /* 地下を走る線路と地上の線は、並んでいても重ならない */
  const under = s => c.k.some(k => k[2] === 't' && k[1] - k[0] >= 100 && k[0] <= s && s <= k[1]), deep = s => c.k.some(k => k[2] === 't' && k[3] <= -9 && k[0] <= s && s <= k[1]), nrm = [], O = []; let hit = 0;
  for (let i = 0; i <= N; i++) {
    const a = P[Math.max(0, i - 1)], b = P[Math.min(N, i + 1)], l = D(a, b) || 1, u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], n = [-u[1], u[0]], k = scale(P[i][1]), low = under(i * ds), far = deep(i * ds), set = []; nrm.push([n[0] * k, n[1] * k]);
    for (let x = -1; x < 2; x++) for (let y = -1; y < 2; y++) for (const [q, w, e] of grid.get(key(Math.floor(P[i][0] / G) + x, Math.floor(P[i][1] / G) + y)) || []) {
      const dx = w[0] - q[0], dy = w[1] - q[1], m = Math.hypot(dx, dy) || 1, par = Math.abs(dx * u[0] + dy * u[1]) / m; if (par < .94) continue;
      const den = dx * u[0] + dy * u[1], t = ((P[i][0] - q[0]) * u[0] + (P[i][1] - q[1]) * u[1]) / den; if (t < -.02 || t > 1.02) continue;
      const o = ((q[0] + dx * t - P[i][0]) * n[0] + (q[1] + dy * t - P[i][1]) * n[1]) / k; if (Math.abs(o) > FAR + SIDE) continue;
      const lv = height(e, P[i]); if (far ? lv > -1.5 : low ? lv >= 0 || lv < -1.5 : lv <= -1) continue; if (!set.some(z => Math.abs(z - o) < 1)) set.push(o); if (Math.abs(o) < SIDE - 5) hit++;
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
  return { c: { p, s: sm, k: tr(c.k), v: tr(c.v), n: tr(c.n), x: (c.x || []).map(([m, ...z]) => [f(m), ...z]), w: (c.w || []).map(([m, z]) => [f(m), z]), known: c.known, top: c.top, plan: c.plan }, f, len, over };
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
    for (const [p, q] of hit) { const u = side(p, q, a), v = side(p, q, b), w = side(a, b, p), z = side(a, b, q); if (u * v >= 0 || w * z >= 0) continue; const t = u / (u - v), f = w / (w - z), sin = Math.abs((b[0] - a[0]) * (q[1] - p[1]) - (b[1] - a[1]) * (q[0] - p[0])) / L / (D(p, q) || 1); out.push([c.s[i - 1] + L * t / k, (p[2] || 0) + ((q[2] || 0) - (p[2] || 0)) * f, Math.min(200, 40 / Math.max(.1, sin)), (Math.atan2(q[0] - p[0], q[1] - p[1]) / rad + 360) % 180]) }
  }
  return out;
}
export function levels(c, flats, o, ends = [], X = []) {
  const N = Math.ceil(c.s[c.s.length - 1] / STEP), want = new Int8Array(N + 1), soft = new Float64Array(N + 1), fix = new Uint8Array(N + 1);
  for (const [t, l, min] of [['b', o.up, o.minB], ['t', -o.down, o.minT]]) if (l) for (const [a, b] of t === 'b' ? raised(c.k) : groups(c.k.filter(k => k[2] === t), 25)) if (b - a >= min) for (let i = Math.floor(a / STEP); i <= Math.min(N, Math.ceil(b / STEP)); i++) want[i] = l;
  /* 大深度地下（重なりの順が -9）は、ふつうの地下より1段深くする */
  const far = o.down ? c.k.filter(k => k[2] === 't' && k[3] <= -9) : []; for (const [a, b] of far) for (let i = Math.floor(a / STEP); i <= Math.min(N, Math.ceil(b / STEP)); i++) want[i] = -o.down - 1;
  for (const [a, b] of flats) for (let i = Math.max(0, Math.floor(a / STEP)); i <= Math.min(N, Math.ceil(b / STEP)); i++) fix[i] = 1;
  /* 地図の登録で、交わる相手より上（下）と分かっている所。同じ高架（地下）どうしなら、もう1段上（下）を通す */
  const G = (c.x || []).filter(q => q[2] > 0 && o.up > 0 || q[2] < 0 && o.down > 0).map(q => [q[0], q[2] > 0 ? o.up + 1 : -o.down - 1]);
  const lo = Math.min(-o.down, ...ends.filter(e => e != null)) - (X.length || G.length ? 2 : far.length ? 1 : 0), hi = Math.max(o.up, ...ends.filter(e => e != null)) + (X.length || G.length ? 2 : 0), W = hi - lo + 1, cost = (i, l) => { const w = want[i]; if (w === l) return 0; if (!w) return Math.abs(l) * (l < 0 ? 1.3 : o.hsr ? .3 : 1); if (!l) return w > 0 ? 9 : 4; return Math.sign(w) === Math.sign(l) ? 1 : 60 };
  const sag = i => { const a = at(c, i * STEP), b = at(c, (i + RN) * STEP), m = at(c, (i + RN / 2) * STEP), L = D(a, b) || 1; return Math.abs((b[0] - a[0]) * (m[1] - a[1]) - (b[1] - a[1]) * (m[0] - a[0])) / L / scale(m[1]) };
  const cum = Array.from({ length: W }, (_, l) => { const s = new Float64Array(N + 2); for (let i = 0; i <= N; i++) s[i + 1] = s[i] + cost(i, l + lo); return s }), fc = new Uint32Array(N + 2); for (let i = 0; i <= N; i++) fc[i + 1] = fc[i] + fix[i];
  /* 今ある線路と交わる所では、1段以上はなれた高さにする */
  const no = Array.from({ length: W }, (_, l) => { const s = new Float64Array(N + 2), v = new Uint16Array(N + 1); const put = (x, w, z) => { for (let i = Math.max(0, Math.floor((x - w) / STEP)); i <= Math.min(N, Math.ceil((x + w) / STEP)); i++) v[i] = Math.max(v[i], z) };
    for (const [x, h, w, br] of X) {
      /* 登録の交わりのうち、どれがこの線路との交わりか。近さと、相手の線の向きで見分ける */
      let e = null, far = 90; for (const q of c.x || []) { const t = q[3] == null || br == null ? 0 : Math.abs((q[3] - br + 270) % 180 - 90), v = Math.abs(q[0] - x) + t * 2; if (Math.abs(q[0] - x) < 150 && t < 35 && v < far) { far = v; e = q } }
      const d = l + lo - h, own = (c.k || []).find(q => q[0] <= x + 5 && q[1] >= x - 5)?.[2]; if (h < 0 && own !== 't') e = [x, 1]; else if (h > 0 && own !== 'b' && !e) e = [x, -1]; else if (!e && own) e = [x, own === 't' ? -1 : own === 'b' ? 1 : 0]; if (Math.abs(d) < .99) put(x, w, 600); else if (e && e[1] * d < 0) put(x, w, 500) }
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
const GAP = 20, EDGE = 8;   // ホームの先に続ける、まっすぐな線路の長さ。線の終わりの余白
export const DEFAULTS = { xo: 'real', up: 1, down: 1, minB: 50, minT: 100, piece: 500, platform: 0, cars: 0, tol: 12, speed: true, tracks: 0, quad: 'dir', pass: 'auto', rmin: 120 };
const mode = (iv, a, b, share) => { const w = {}; let t = 0; for (const [x, y, z] of iv) { const d = Math.min(b, y) - Math.max(a, x); if (d > 0) { w[z] = (w[z] || 0) + d; t += d } } return t >= (b - a) * share ? +Object.keys(w).sort((x, y) => w[y] - w[x])[0] : 0 };
/* 線路の数。o.tracks が 1・2・4 ならその数、0 なら登録に合わせる（複々線は、区間の6割より多くが4本以上のとき） */
function count(c, a, b, o) {
  if (+o.tracks) return +o.tracks; const n = mode(c.n, a, b, .3) || (o.hsr ? 2 : 1); if (n < 2) return 1; if (o.hsr) return 2;
  let q = 0, t = 0; for (const [x, y, z] of c.n) { const d = Math.min(b, y) - Math.max(a, x); if (d > 0) { t += d; if (z >= 4) q += d } } return q > t * .6 && t > (b - a) * .6 ? 4 : 2;
}
/* 今ある線路と並ぶ区間があるとき、'beside'（横に並べる）か 'use'（今ある線路を使い、残りだけ足す）で計画を分ける。
   戻り値の parts が計画のリスト。share は選べるときだけ入る */
export function plans(c, stops, opt = {}, base = null) {
  /* 途中の駅が、直通する別の路線の終点としてもうあるとき（日比谷線の北千住に東武伊勢崎線を足すなど）は、そこで分けて、両がわをその駅につなぐ */
  if (base && stops.length > 2) {
    const o = { ...DEFAULTS, ...opt }; for (let i = 1; i < stops.length - 1; i++) {
      const s = stops[i], p = at(c, s.s), near = q => { const v = at(c, s.s + q); return [v[0] - p[0], v[1] - p[1]] }, hit = [[1, 300], [-1, -300]].find(([d, q]) => openEnds(base, { ...s, to: stops[i + d].name }, c, near(q), o).some(x => x.name === s.name && !x.branch && x.d < 300 && through(s.name, x.next, stops[i + d].name)));
      if (!hit || opt.link?.[s.name] === 'no') continue; const A = plans(c, stops.slice(0, i + 1), { ...opt, join: [...(opt.join || []), s.name] }, base), Z = plans(c, stops.slice(i), { ...opt, join: [...(opt.join || []), s.name] }, base); if (A.error || Z.error || !A.parts.length || !Z.parts.length) break;
      if (!A.parts[A.parts.length - 1].nodes.some(n => n.name === s.name && n.old) || !Z.parts[0].nodes.some(n => n.name === s.name && n.old)) break; return { parts: [...A.parts, ...Z.parts], share: A.share || Z.share };
    }
  }
  const o = { ...DEFAULTS, ...opt }, n = stops.length, all = stops.map(s => { if (!base) return []; const p = at(c, s.s); return base.st.filter(x => x.name === s.name && D(base.nodes[x.node], p) / scale(p[1]) < 300).map(x => x.node) }), old = [], run = [];
  for (let i = 0; i + 1 < n; i++) { let hit = false; for (const a of all[i]) for (const b of all[i + 1]) if (!hit && linked(base, a, b, c, o)) { hit = true; if (run[i - 1] !== true) old[i] = a; old[i + 1] = b } run.push(hit) }
  const k = run.filter(Boolean).length; if (!k) return { parts: safe(c, stops, opt, base) };
  /* 共用が終わる駅が今の線路の端なら、同じ路線の続きとみなす */
  const edge = stops.map((_, i) => i).filter(i => i && i < n - 1 && run[i - 1] !== run[i]), auto = edge.every(i => ways2(base, old[i]) === 1) ? 'use' : 'beside', share = { mode: o.share || auto, count: k, from: stops[run.indexOf(true)].name, to: stops[run.lastIndexOf(true) + 1].name };
  if (share.mode === 'beside') try { return { parts: safe(c, stops, opt, base), share } } catch (e) { return { parts: [], share, error: e.message } }
  if (k === n - 1) return { parts: [], share, error: 'この区間は、もう全部入っています。' };
  const parts = []; for (let i = 0; i < n - 1;) { if (run[i]) { i++; continue } let j = i; while (j < n - 1 && !run[j]) j++; const S = stops.slice(i, j + 1); try { parts.push(...safe(c, S, { ...opt, own: 0, branch: [i ? S[0].name : '', j < n - 1 ? S[S.length - 1].name : '', ...(opt.branch || [])].filter(Boolean) }, base)) } catch (e) { return { parts: [], share, error: e.message } } i = j }
  return { parts, share };
}
/* どうしても曲がりきれない所が残ったら、その駅の間だけ線路を入れずに、前後を別々に作る */
function safe(c, stops, opt, base) {
  const P = plan(c, stops, opt, base); if (!P.tight) return [P]; const no = new Set(P.bad.map(b => b.e.a)), names = P.nodes.map(n => n.name), out = [], gone = []; let from = 0;
  for (let i = 0; i < names.length; i++) if (i === names.length - 1 || no.has(i)) {
    const S = stops.slice(stops.findIndex(s => s.name === names[from]), stops.findIndex(s => s.name === names[i]) + 1); if (i > from) try { const Q = plan(c, S, opt, base); if (Q.tight && S.length > 2 && S.length < stops.length) out.push(...safe(c, S, opt, base)); else if (Q.tight) gone.push([names[from], names[i]]); else out.push(Q) } catch { gone.push([names[from], names[i]]) }
    if (no.has(i)) gone.push([names[i], names[i + 1]]); from = i + 1;
  }
  if (!out.length) throw new Error('曲がりが急すぎて、ゲームの線路では作れませんでした。'); out[0].warn.push(`曲がりが急すぎてゲームで作れないため、${gone.slice(0, 3).map(g => `「${g[0]}」〜「${g[1]}」`).join('、')}${gone.length > 3 ? `など${gone.length}か所` : ''}には線路を入れていません。ゲームで手でつないでください`); return out;
}
export function plan(c, stops, opt = {}, base = null) {
  const o = { ...DEFAULTS, ...opt }, warn = [], ends = [], moved = [];
  const given = c;
  /* つくりの登録がほとんどない線（計画線など）は、選んだ高さを全体に使う */
  if (o.blank && (c.known < .5 || c.plan)) c = { ...c, n: [[0, c.s[c.s.length - 1], 2]], k: [[0, c.s[c.s.length - 1], o.blank > 0 ? 'b' : 't', o.blank]] };
  if (o.flat) { const cut = v => o.flat.reduce((v, [a, b]) => v.flatMap(([x, y, ...z]) => [[x, Math.min(y, a), ...z], [Math.max(x, b), y, ...z]].filter(q => q[1] > q[0])), v); c = { ...c, k: cut(c.k), x: (c.x || []).filter(q => !o.flat.some(([a, b]) => q[0] > a && q[0] < b)) } }
  let S = stops.map(s => ({ ...s, old: same(base, s, c) })), off = 0;
  if (base) {
    /* 線路の端にある同じ駅からは、そのまま続ける */
    S.forEach((s, i) => {
      const was = s.old, z = i === S.length - 1; s.old = null; if (s.fix) { s.old = s.fix; s.s += (i ? -1 : 1) * s.old.far; return }
      if (!i || z) {
        const p = at(c, s.s), q = at(c, s.s + (i ? -300 : 300)), list = openEnds(base, { ...s, to: S[i ? i - 1 : 1].name }, c, [q[0] - p[0], q[1] - p[1]], o), want = o.link?.[s.name];
        s.old = want === 'no' ? null : list.find(x => x.key === want) || list.find(x => x.name === s.name && x.d < 300 && (o.branch?.includes(s.name) && x.st >= (o.own || 0) || !x.branch && x.mine || o.join?.includes(s.name) && x.d < 300 || through(s.name, x.next, S[i ? i - 1 : 1].name))) || null;
        if (list.length) ends.push({ name: s.name, list, on: s.old?.key || 'no' }); if (s.old) { s.s += (i ? -1 : 1) * s.old.far; return }
      }
      if (was) { s.near = was; if (!ends.some(e => e.name === s.name)) moved.push(s.name) }
    });
    if (moved.length) warn.push(`もうある駅（${moved.slice(0, 3).join('、')}${moved.length > 3 ? `など${moved.length}駅` : ''}）は、別の駅にして横に並べます`);
    /* 残った区間だけの線にする */
    const a = S[0].s, b = S[S.length - 1].s, cut = v => v.map(([x, y, ...z]) => [Math.max(x, a) - a, Math.min(y, b) - a, ...z]).filter(v => v[1] > v[0]), p = between(c, a, b);
    c = { p, s: measure(p), k: cut(c.k), v: cut(c.v), n: cut(c.n), x: (c.x || []).map(([m, ...z]) => [m - a, ...z]), w: (c.w || []).map(([m, z]) => [m - a, z]), known: c.known, top: c.top, plan: c.plan }; off = a; for (const s of S) s.s -= a;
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
    const p = out[out.length - 1]; s.len = s.old?.far ? 0 : o.short?.has(s.name) ? Math.min(o.tiny ? 60 : 100, cars(s)) : cars(s);
    if (p) {
      const gap = s.s - p.s, need = () => (p.end ? p.len : p.len / 2) + s.len / 2 + 2 * CLR + 40, was = [p.len, s.len]; while (need() > gap && Math.max(p.len, s.len) > 60) p.len > s.len ? p.len -= 20 : s.len -= 20;
      if (need() > gap) { p.len = was[0]; if (s === S[S.length - 1] && out.length > 1) { warn.push(`「${p.name}」は次の駅と近すぎるため、外しました`); out.pop(); s.len = was[1] } else { warn.push(`「${s.name}」は前の駅と近すぎるため、外しました`); continue } }
    }
    s.end = !out.length; out.push(s);
  }
  if (out.length < 2) throw new Error('駅が2つ以上入る区間を選んでください。'); S = out; S[S.length - 1].end = true;
  /* 駅の両側に、ホームとまっすぐ並ぶ点を置く */
  S.forEach((s, i) => { const h = s.ext = s.old?.far ? Math.max(CLR, Math.min(90, Math.abs((S[i ? i - 1 : 1] || s).s - s.s) / 3)) : s.end ? s.len + CLR : s.len / 2 + CLR; s.a = i ? s.s - h : null; s.b = i < S.length - 1 ? s.s + h : null; if (s.old) s.p = s.old.p; else if (s.end) s.p = at(c, s.s); else { const p = at(c, s.a), q = at(c, s.b); s.p = lerp(p, q, (s.s - s.a) / (s.b - s.a)) }
    s.mv = [0, 0]; if (s.near) { const p = at(c, s.a ?? s.s), q = at(c, s.b ?? s.s), l = D(p, q) || 1, n = [-(q[1] - p[1]) / l, (q[0] - p[0]) / l], k = scale(s.p[1]), g = SIDE - Math.abs((s.p[0] - s.near.p[0]) * n[0] + (s.p[1] - s.near.p[1]) * n[1]) / k; if (g > 0) { const d = ((s.p[0] - s.near.p[0]) * n[0] + (s.p[1] - s.near.p[1]) * n[1] < 0 ? -1 : 1) * g * k; s.mv = [n[0] * d, n[1] * d]; s.p = [s.p[0] + s.mv[0], s.p[1] + s.mv[1]] } } });
  const H = levels(c, S.map(s => [s.a ?? s.s, s.b ?? s.s]), o, [S[0].old?.level, S[S.length - 1].old?.level], base ? crosses(c, base) : []), nodes = S.map(s => ({ name: s.name, p: s.p, level: H.at(s.s), len: s.len, y: +o.lay ? null : s.y, s: s.s, old: s.old })), edges = [], fold = [];
  for (let i = 1; i < S.length; i++) {
    const a = S[i - 1].b, b = S[i].a, q = between(c, a, b), qs = measure(q), base = a, held = [], lock = new Set();
    for (const [j, st] of [[0, S[i - 1]], [q.length - 1, S[i]]]) if (st.old) { const h = st.ext * scale(st.p[1]); q[j] = [st.p[0] + st.old.out[0] * h, st.p[1] + st.old.out[1] * h] } else if (st.mv[0] || st.mv[1]) q[j] = [q[j][0] + st.mv[0], q[j][1] + st.mv[1]];
    const put = s => { const t = s - base; if (t < 25) return 0; if (qs[qs.length - 1] - t < 25) return q.length - 1; let j = qs.findIndex(x => x >= t - 1); if (j < 0) j = qs.length - 1; if (Math.abs(qs[j] - t) > 1) { q.splice(j, 0, at(c, s)); qs.splice(j, 0, t); for (let h = 0; h < held.length; h++) if (held[h] >= j) held[h]++ } return j };
    const rs = H.ramps.filter(r => r[0] >= a - 1 && r[1] <= b + 1);
    for (const r of rs) { held.push(put(r[0] - 4)); held.push(put(r[1] + 4)) }
    for (let h = 0; h < held.length; h += 2) lock.add(held[h] + ',' + held[h + 1]);
    /* 駅の点も角になるので、前後の駅をふくめて曲線を決める */
    const all = [S[i - 1].p, ...q, S[i].p], sh = new Set([...lock].map(x => x.split(',').map(v => +v + 1).join(',')));
    const C = corners(all, [1, all.length - 2, ...held.map(h => h + 1)], { ...o, lock: sh }), sa = S[i - 1].s, sb = S[i].s;
    const pis = C.slice(1, -1).map(x => { const s = base + (qs[x.i - 1] ?? 0); return { p: x.p, r: x.r, s, level: lv(H, rs, s) } });
    /* ホームのすぐ先は、線路の区切りを置けるように、曲線を短くする */
    for (const [j, st] of [[0, S[i - 1]], [pis.length - 1, S[i]]]) { const q = pis[j]; if (!q?.r) continue; const a = (pis[j - 1] || S[i - 1]).p, b = (pis[j + 1] || S[i]).p, h = Math.atan2(b[1] - q.p[1], b[0] - q.p[0]) - Math.atan2(q.p[1] - a[1], q.p[0] - a[0]), t = Math.tan(Math.abs(Math.atan2(Math.sin(h), Math.cos(h))) / 2), room = D(q.p, st.p) / scale(st.p[1]) * .998 - (st.old?.far ? 0 : st.end ? st.len : st.len / 2), max = Math.max(room - 5, 1), n = nodes[st === S[i] ? i : i - 1]; if (q.r * t > max) { if (max / t < (o.hsr ? 200 : 60) && !st.old) { n.joint = 1; continue } q.r = max / t } if (room < 1.6) fold.push([i - 1, q]); (n.gap ||= [])[st === S[i] ? 0 : 1] = Math.max(1.5, Math.min(GAP, room - 2 - q.r * t)) }
    const f = curve(all, C.map(x => x.i), radii(all, C.map(x => x.i), o.hsr ? CAPH : CAP, scale(all[0][1])));
    edges.push({ line: f, off: Math.max(...q.map(x => { let d = Infinity; for (let j = 1; j < f.length; j++) d = Math.min(d, D(x, foot(x, f[j - 1], f[j]))); return d })) / scale(all[0][1]), a: i - 1, b: i, pis, from: sa, to: sb, tracks: count(c, sa, sb, o), limit: o.speed ? (v => v >= (o.hsr ? 320 : 999) ? 0 : v)(mode(c.v, sa, sb, .4) || c.top || 0) : 0, hsr: !!o.hsr });
  }
  /* 登録に合わせるとき：複々線のあいだに1区間だけ残った短い複線はうめ、1区間だけの短い複々線は複線にする */
  if (!+o.tracks) { const T = edges.map(e => e.tracks), km = e => e.to - e.from; edges.forEach((e, i) => { if (T[i] === 2 && T[i - 1] === 4 && T[i + 1] === 4 && km(e) < 2500) e.tracks = 4 }); const U = edges.map(e => e.tracks); edges.forEach((e, i) => { if (U[i] === 4 && U[i - 1] !== 4 && U[i + 1] !== 4 && km(e) < 2500) e.tracks = 2 }) }
  /* 渡り線：線の終わりの駅と、登録のある所（近い2本は両渡りにまとめる） */
  const xo = edges.map(() => []), last = edges.length - 1; if (o.xo !== 'no') {
    const W = []; if (o.xo !== 'end') for (const [m, z] of [...(c.w || [])].sort((a, b) => a[0] - b[0])) { const q = W[W.length - 1]; if (q && m - q[0] < 70) { q[1] |= z; continue } W.push([m, z]) }
    const t0 = !nodes[0].old, t1 = !nodes[last + 1].old, S0 = S[0].s, S1 = S[S.length - 1].s; if (t0) xo[0].push({ s: nodes[0].len + 60, kind: 3, max: 450, end: 1 }); if (t1) xo[last].push({ s: edges[last].to - edges[last].from - nodes[last + 1].len - 60, kind: 3, max: 450, end: 1 });
    for (const [m, z] of W) { if (t0 && m < S0 + 600 || t1 && m > S1 - 600) continue; const i = edges.findIndex(e => m > e.from && m <= e.to); if (i >= 0) xo[i].push({ s: m - edges[i].from, kind: z, max: 300 }) }
  }
  /* 単線の駅：ホームを2つにすると、ゲームがすれ違い用の線路を足す */
  const known = S.some(s => s.x); nodes.forEach((n, i) => { const near = edges.filter(e => e.a === i || e.b === i); n.two = near.some(e => e.tracks > 1) || o.pass === 'all' || o.pass === 'auto' && (!known || S[i].x || !i || i === S.length - 1) ? 2 : 1 });
  /* 急な曲線が残ったら、その近くの高架やトンネルをやめて坂をなくすか、となりの駅のホームを5両までにして、作り直す */
  const bad = edges.flatMap(e => { const q = [nodes[e.a], ...e.pis, nodes[e.b]], k = scale(q[0].p[1]), least = (e.hsr ? 54 : 31) + 2 * (Math.max(e.tracks, 2) - 2), T = q.map((v, i) => { if (!i || i === q.length - 1) return 0; const u = q[i - 1].p, w = q[i + 1].p, h = Math.atan2(w[1] - v.p[1], w[0] - v.p[0]) - Math.atan2(v.p[1] - u[1], v.p[0] - u[0]); return Math.abs(Math.atan2(Math.sin(h), Math.cos(h))) }); { const A = nodes[e.a], Z = nodes[e.b], half = (n, z) => n.old?.far ? 0 : z ? n.len : n.len / 2, free = D(A.p, Z.p) / k - half(A, !e.a) - half(Z, e.b === nodes.length - 1); if (free < 8) return [{ s: e.pis[0]?.s ?? e.from, e }] } return e.pis.filter((v, j) => { const i = j + 1, l = D(q[i - 1].p, v.p) / k; return T[i] > .007 && v.r < least || T[i] > 2.6 || l < .5 }).map(v => ({ s: v.s, e })) }), tight = (bad.push(...fold.map(([i, q]) => ({ s: q.s, e: edges[i] }))), bad.length);
  if (tight && !opt.redo) {
    let best = null; const zone = [], ns = new Set(); for (let g = 0; g < 5; g++) {
      for (const x of (best || { bad }).bad) { zone.push([x.s + (best || { off }).off - 450, x.s + (best || { off }).off + 450]); if (g) for (const i of [x.e.a, x.e.b]) ns.add((best || { nodes }).nodes[i].name) }
      try { const P = plan(given, stops, { ...opt, redo: 1, flat: zone, short: ns }, base); if (!best || P.tight < best.tight) best = P } catch { break } if (!best.tight) break;
    }
    /* それでもだめなら、無理のあるつなぎ方をやめて別の駅にし、近すぎる駅は外す */
    for (let g = 0; g < 3 && best?.tight; g++) { const link = { ...opt.link }, skip = new Set(opt.skip); for (const { e } of best.bad) { for (const i of [e.a, e.b]) if (best.nodes[i].old && !opt.link?.[best.nodes[i].name]) link[best.nodes[i].name] = 'no'; ns.add(best.nodes[e.a].name).add(best.nodes[e.b].name); if (g && e.to - e.from < 130 + (best.nodes[e.a].len + best.nodes[e.b].len) / (e.a && e.b < best.nodes.length - 1 ? 2 : 1) && best.nodes.length > 3) skip.add(best.nodes[e.b === best.nodes.length - 1 ? e.a : e.b].name) } try { const P = plan(given, stops.filter(s => !skip.has(s.name)), { ...opt, redo: 1, flat: zone, short: ns, tiny: 1, rmin: 45, link, skip }, base); if (P.tight < best.tight) { if (skip.size) P.warn.push(`「${[...skip].join('」「')}」は、となりの駅と近すぎるため外しました`); best = P } else if (g) break } catch { if (g) break } }
    if (best && best.tight < tight) return best;
  }
  if (tight) warn.push(`急すぎる曲線が${tight}か所あり、その区間はゲームで置けないことがあります`);
  return { nodes, edges, xo, bad, off, tight, quad: o.quad, piece: +o.piece, warn, ends, levels: H, length: S[S.length - 1].s - S[0].s, from: S[0].s };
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
  k = 0; o.P = part(() => { k += r.u(); const f = r.u(), on = f & 2 ? [r.u() - 1, r.u(), r.u() / 1000] : null; if (f & 4) r.u(); if (f & 8) r.u(); const len = r.u(); if (k >= o.S.n) throw new Error(NEWER); o.st[k].len = len; if (on && on[0] >= 0) { o.st[k].on = on[0]; o.st[k].mid = on[2] } }); o.lastK = k;
  const ls = r.i; for (let n = r.u(); n--;) for (let m = r.u(); m--;) r.u(); o.sets = [ls, r.i];
  let a = 0; o.edges = []; o.E = part(() => { const from = r.i;
    a += r.n(); const e = a + r.n(), f = r.u(), joined = f >> 8 & 1, built = f & 1; if (a < 0 || e < 0 || a >= o.nodes.length || e >= o.nodes.length || f >> 12) throw new Error(NEWER);
    const tr = []; for (let n = r.u(); n--;) { const v = r.u(), pur = v >> 2 & 3; if (pur === 1) r.u(); const at = r.i, j = joined ? r.u() : 0; const id = [256, 512].map(q => j & q ? r.u() : 0); o.maxEnd = Math.max(o.maxEnd, ...id); tr.push({ id, j, at, z: r.i, joined, way: v & 3 }); if (v & 16) { r.n(); for (let z = r.u(); z--;) { r.u(); r.u(); r.n(); r.u() } } }
    let px = Math.round(o.nodes[a][0] * 1000), py = Math.round(o.nodes[a][1] * 1000); const pi = []; for (let n = r.u(); n--;) { px += r.n(); py += r.n(); const q = r.u() / 1000; pi.push([px / 1000, py / 1000, r.n() / 5, q]) }
    o.edges.push({ a, b: e, at: from, built, tr, hsr: (f >> 5 & 7) === 1, p: [o.nodes[a], ...pi, o.nodes[e]] });
  }); o.lastA = a;
  o.rows = new Map(); o.C = part(() => { const at = r.i, node = r.u(), n0 = r.i; o.rows.set(node, { at, n0, n: r.u(), z: 0 }); r.i = n0; for (let n = r.u(); n--;) { o.maxEnd = Math.max(o.maxEnd, r.u(), r.u()) } });
  o.tail = r.i; o.at = new Map(); o.edges.forEach((e, i) => { for (const n of [e.a, e.b]) { if (!o.at.has(n)) o.at.set(n, []); o.at.get(n).push(i) } });
  /* 駅どうしのつながり。線路の途中にある駅（inner）も、線路をそこで分けたものとして数える */
  o.stop = new Set(o.st.map(s => s.node)); o.nb = new Map(); const mid = new Map(), put = (a, b, i) => { for (const [x, y] of [[a, b], [b, a]]) { if (!o.nb.has(x)) o.nb.set(x, []); o.nb.get(x).push([y, i]) } };
  for (const s of o.st) { const e = o.edges[s.on]; s.inner = !!e && e.a !== s.node && e.b !== s.node; if (s.inner) mid.set(s.on, [...(mid.get(s.on) || []), s]) }
  o.edges.forEach((e, i) => { let a = e.a; for (const s of (mid.get(i) || []).sort((x, y) => x.mid - y.mid)) { put(a, s.node, i); a = s.node } put(a, e.b, i) }); return o;
}
const blank = leftHand => { const w = new W(); w.t('TWT7'); w.f(140); w.f(38); w.u(BODY); w.u(2); w.u(leftHand ? 0 : 1); for (let i = 0; i < 7; i++) w.u(0); w.t('LUI1'); w.u(1); w.u(0); w.t('LBN1'); w.u(0); w.t('LEK1'); w.u(0); return new Uint8Array(w.b) };
/* 残りの部分に、区間ごとの最高速度（LPS1）を足す。場所がはっきり分からなければ足さない（null） */
const TAGS = 'LUI1 LNK1 LAU1 LHS1 LBS1 LBS2 LRT1 LGR1 LGL1 LOR1 LPH1 LSP1 LFR1 LFR2 LFR3 BLD1 LBD1 LBP1 LHO1 LMN1 LBH1 LOW1 LSL1 LPC1 LTW1 LPS1 LWE1 LOS1 LPD1 LHR1 LFZ1 LSN1 LFD1 LGN1 LRA1 LWP1 LFB1 LBR1 LBT1 LBQ1 LBO1 LBE1 LBA1 LBY1 LBK1 LAP1 LAF1 LOF1 LBN1 LMV1 LSJ1 LPX1 LPF1 LXS1 LRW1 LFC1 LMP1 LBO2 LEX1 LRW2 LTW2 LSS1 LPF2 LXS2 LTE1 LTE2 LRS1 LBZ1 LBL1 LKU1 LXD1 LLT1 LLG1 LPN1 LEK1 LES1 LWT1'.split(' '), LPS = TAGS.indexOf('LPS1');
/* 複線と複々線のさかい目を、駅の外の平らでまっすぐな所に置く。置けないときは、区間の全部を駅に合わせる */
function split(P, e, ta, tb) {
  const t = e.tracks, one = n => [{ a: 'a', b: 'b', tracks: n, pis: e.pis }], big = Math.max(t, ta, tb); if (ta === t && tb === t) return one(t);
  const A = P.nodes[e.a], Z = P.nodes[e.b], Q = [{ p: A.p, level: A.level }, ...e.pis, { p: Z.p, level: Z.level }], k = scale(A.p[1]), n = Q.length, L = [], tl = new Float64Array(n);
  for (let i = 1; i < n; i++) L.push(D(Q[i - 1].p, Q[i].p) / k);
  for (let i = 1; i < n - 1; i++) if (Q[i].r) { const a = Q[i - 1].p, b = Q[i].p, c = Q[i + 1].p, h = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]); tl[i] = Q[i].r * Math.tan(Math.abs(Math.atan2(Math.sin(h), Math.cos(h))) / 2) }
  const ends = [!e.a && !A.old, e.b === P.nodes.length - 1 && !Z.old], T = L.reduce((a, b) => a + b, 0), find = rev => { let s = 0; for (let j = 1; j < n; j++) { const i = rev ? n - j : j, l = L[i - 1], x = rev ? i : i - 1, y = rev ? i - 1 : i, from = Math.max(s + tl[x], (rev ? Z : A).len / (ends[rev ? 1 : 0] ? 1 : 2) + 45), to = s + l - tl[y]; if (s > T * .6) return null; if (Q[x].level === Q[y].level && to - from >= 50) { const at = Math.min(from + 100, to - 25) - s; return { i, p: lerp(Q[x].p, Q[y].p, at / l), level: Q[x].level, plain: 1 } } s += l } return null };
  const u = ta !== t ? find(false) : null, v = tb !== t ? find(true) : null; if (ta !== t && !u || tb !== t && !v || u && v && u.i > v.i) return one(ta !== t && P.nodes[e.a].old ? ta : tb !== t && P.nodes[e.b].old ? tb : big);
  if (u && v && u.i === v.i && D(u.p, Q[u.i - 1].p) + 60 * k > D(v.p, Q[u.i - 1].p)) return one(big);
  const o = [], cut = (a, b, tr, i, j) => o.push({ a, b, tracks: tr, pis: e.pis.slice(i, j) }), i = u ? u.i - 1 : 0, j = v ? v.i - 1 : e.pis.length;
  if (u) cut('a', u, ta, 0, i); cut(u || 'a', v || 'b', t, i, j); if (v) cut(v, 'b', tb, j); return o;
}
/* 線路を約 piece m ごとに区切る。区切りは、平らでまっすぐな所に置く（形は変わらない）。ゲームで一部だけ消したり直したりしやすくなる。
   want は渡り線を置きたい所 [{s:Aからm, kind:1 左から右|2 右から左|3 両方, max:ずれてよい距離}]。置けたものは戻り値の xo に入る */
const XL = 77, XG = 8.4;   // 渡り線の長さ、両渡りのずらし
function chop(P, e, parts, piece, want = [], clear = [0, 0]) {
  const A = P.nodes[e.a], Z = P.nodes[e.b], k = scale(A.p[1]), out = [], S = []; let off = 0; out.xo = []; out.put = 0;
  for (const x of parts) {
    const a = x.a === 'a' ? A : x.a, b = x.b === 'b' ? Z : x.b, Q = [a, ...x.pis, b], n = Q.length, tl = new Float64Array(n), W = []; let T = 0;
    for (let i = 1; i < n - 1; i++) if (Q[i].r) { const u = Q[i - 1].p, v = Q[i].p, w = Q[i + 1].p, h = Math.atan2(w[1] - v[1], w[0] - v[0]) - Math.atan2(v[1] - u[1], v[0] - u[0]); tl[i] = Q[i].r * Math.tan(Math.abs(Math.atan2(Math.sin(h), Math.cos(h))) / 2) }
    for (let i = 1; i < n; i++) { const l = D(Q[i - 1].p, Q[i].p) / k; if (Q[i - 1].level === Q[i].level) W.push({ i, s: T, l, f: T + tl[i - 1] + 6, g: T + l - tl[i] - 6 }); T += l }
    const lo = x.a === 'a' ? A.len + 45 : 60, hi = T - (x.b === 'b' ? Z.len + 45 : 60), end = v => x[v] === v && (v === 'a' ? A : Z);
    S.push({ x, Q, W, T, off, lo, hi, cut: [], used: [], xa: end('a') ? A.half + GAP + 10 + clear[0] : 15, xb: T - (end('b') ? Z.half + GAP + 10 + clear[1] : 15) }); off += T;
  }
  for (const q of want) {
    let best = null; for (const v of S) if (v.x.tracks === e.tracks && e.tracks % 2 === 0) for (const w of v.W) {
      const f = Math.max(w.f, v.xa), g = Math.min(w.g, v.xb), gx = q.kind === 3 ? XG : 0, l = Math.min(XL, g - f - gx); if (l < 45) continue; const half = (l + gx) / 2, c = Math.max(f + half, Math.min(g - half, q.s - v.off)), d = Math.abs(c + v.off - q.s);
      if (d <= q.max && (!best || d < best.d) && !v.used.some(u => c + half > u[0] - 25 && c - half < u[1] + 25)) best = { d, v, w, a: c - half, l, gx };
    }
    if (!best) continue; out.put++; const { v, w, a, l, gx } = best, node = s => { const n = { p: lerp(v.Q[w.i - 1].p, v.Q[w.i].p, (s - w.s) / w.l), level: v.Q[w.i].level, plain: 1 }; v.cut.push({ i: w.i, s, n }); return n };
    v.used.push([a, a + l + gx]); const p = e.tracks === 4 && P.quad === 'line' ? [[0, 1], [2, 3]] : [[e.tracks / 2 - 1, e.tracks / 2]], n = [node(a), gx ? node(a + gx) : null, node(a + l), gx ? node(a + l + gx) : null];
    if (q.kind & 1) out.xo.push({ a: n[0], b: n[2], p, tracks: e.tracks }); if (q.kind & 2) out.xo.push(q.kind === 3 ? { a: n[1], b: n[3], p: p.map(v => [v[1], v[0]]), tracks: e.tracks } : { a: n[0], b: n[2], p: p.map(v => [v[1], v[0]]), tracks: e.tracks });
  }
  for (const v of S) {
    const { x, Q, W, T } = v, B = [[0, v.lo], ...v.used.sort((a, b) => a[0] - b[0]).flatMap(u => [[u[0], u[0] - 25], [u[1], u[1] + 25]]), [T, v.hi]];
    if (piece > 0) for (let j = 0; j < B.length; j += 2) {
      const from = B[j][0], to = B[j + 1][0], m = Math.max(1, Math.round((to - from) / piece)), step = (to - from) / m; let last = from;
      if (m > 1) for (const w of W) { const f = Math.max(w.f, B[j][1]), g = Math.min(w.g, B[j + 1][1]); while (g >= f) { /* 次の区切りの目標に近い所。この直線で届かず、次まで待つと長くなりすぎるときは、直線の終わりに置く */
        const t = last + step, c = t <= g ? Math.max(f, t) : g; if (c - last < step * .6 || to - c < step * .4) break; v.cut.push({ i: w.i, s: c, n: { p: lerp(Q[w.i - 1].p, Q[w.i].p, (c - w.s) / w.l), level: Q[w.i].level, plain: 1 } }); last = c } }
    }
    let from = x.a, j = 0; for (const c of v.cut.sort((a, b) => a.s - b.s)) { out.push({ a: from, b: c.n, tracks: x.tracks, pis: x.pis.slice(j, c.i - 1), sw: v.used.some(u => c.s > u[0] + 1 && c.s < u[1] + 1) }); from = c.n; j = c.i - 1 }
    out.push({ a: from, b: x.b, tracks: x.tracks, pis: x.pis.slice(j) });
  }
  return out;
}
/* 駅の線路ごとのホームの面（1 左、2 右、3 両方）。実際の並び lay（左から t 線路、p ホーム）が分かっていて線路の数が合えばそれを、
   なければ、単線・複線は外がわ、それより多ければ2本ずつの島式にする。片方の向きにホームがないときは外がわに足す */
function layout(lay, w, left, plain) {
  const n = w.length, T = lay && !plain ? [...lay].map((c, i) => c === 't' ? (lay[i - 1] === 'p' ? 1 : 0) + (lay[i + 1] === 'p' ? 2 : 0) : -1).filter(x => x >= 0) : [], real = T.length === n && T.some(x => x), F = real ? T : n === 1 ? [left ? 1 : 2] : Array.from({ length: n }, (_, t) => n === 2 || plain ? t === 0 ? 1 : t === n - 1 ? 2 : 0 : t % 2 ? 1 : 2);
  if (n > 1) for (const d of [1, 2]) if (!w.some((v, t) => v & d && F[t])) { const t = w[0] & d ? 0 : n - 1; F[t] |= t ? 2 : 1 }
  /* 島式ホームの分だけ、線路どうしを広げる（まん中はそのまま） */
  const x = [0]; for (let t = 1; t < n; t++) x.push(x[t - 1] - 4 - (F[t - 1] & 2 || F[t] & 1 ? 6 : 0)); const c = x[n - 1] / 2; return { F, sh: x.map((v, t) => v - c - lane(n, t)) };
}
const lane = (n, t) => (n - 1) * 2 - 4 * t;   // 線路の中心からの横の位置（左がプラス）
/* 駅の両がわで、広げた線路をもどすS字と、線路の数が変わる所のすりつけを決める。
   L は線路の並び。ends は両はしがつながる先の線路の横の位置（なければ null）。room が足りない駅は、島式をやめる */
function spread(L, ends, left) {
  const G = [0]; for (const e of L) G.push(G[G.length - 1] + e.len); const push = L.map(e => new Float64Array(e.tracks)), P = [];
  L.forEach((e, k) => {
    if (!e.st) return; const q = e.st, half = q.len / 2, a0 = G[k] + q.mid - half, a1 = G[k] + q.mid + half; q.tr = e.tracks;
    for (const plain of [0, 1]) {
      const { F, sh } = layout(q.lay, e.ways, left, plain); q.F = F; const big = Math.max(...sh.map(Math.abs)); if (big < .01) return;
      const side = dir => {
        let j = k, far = dir > 0 ? G[k + 1] : G[k], stop = ''; for (;;) { const m = j + dir, y = L[m]; if (!y) { stop = ends[dir > 0 ? 1 : 0] ? (ends[dir > 0 ? 1 : 0].length === e.tracks ? 'old' : 'throat') : 'end'; break } if (y.tracks !== e.tracks) { stop = 'throat'; break } if (y.st) { stop = 'st'; break } if (y.sw) { stop = 'sw'; break } far = dir > 0 ? G[m + 1] : G[m]; j = m; if (Math.abs(far - (dir > 0 ? a1 : a0)) > 400) break }
        const d = Math.abs(far - (dir > 0 ? a1 : a0)); return stop === 'end' || stop === 'throat' && d < 300 ? { full: far, last: j } : { room: stop === 'st' ? d / 2 - 2 : d - 3, last: j } };
      const L0 = side(-1), L1 = side(1), need = Math.sqrt(240 * big - big * big); if (!plain && [L0, L1].some(x => x.room < need)) continue; if (plain) return;
      const V = e.hsr ? 88.89 : 44.44, R = V * V / 1.1, ramp = (x, d) => { if (x.full != null) return [0, V]; d = Math.abs(d); const l = Math.min(Math.sqrt(4 * d * R - d * d), x.room), rad = (l * l + d * d) / 4 / d; return [l, Math.min(V, Math.sqrt(1.1 * rad))] };
      const s0 = L0.full != null ? L0.full - .5 : a0, s1 = L1.full != null ? L1.full + .5 : a1;
      sh.forEach((d, t) => { if (Math.abs(d) < .01) return; const [l0, v0] = ramp(L0, d), [l1, v1] = ramp(L1, d); for (let j = L0.last; j <= L1.last; j++) { if (G[j + 1] <= s0 - l0 + .01 || G[j] >= s1 + l1 - .01) continue; P.push([q, j, t, s0 - G[j], s1 - G[j], d, l0, l1, v0, v1]); if (j === L0.last && L0.full != null || j === L1.last && L1.full != null) push[j][t] = d } });
      return;
    }
  });
  const ease = new Map(), put = (x, t, end, d) => { if (Math.abs(d) < .001) return; const key = x + ':' + t, o = ease.get(key) || { x, t, d: [0, 0], l: [0, 0] }; o.d[end] = d; o.l[end] = Math.min(L[x].len * .9, Math.max(40, Math.abs(d) * 10)); ease.set(key, o) };
  /* 今ある線路（old：先の線路の横の位置）につなぐ所は、位置をそろえる */
  const meet = (x, end, old) => { const e = L[x], n = old.length; if (e.tracks < n) return; for (let t = 0; t < e.tracks; t++) { const at = lane(e.tracks, t) + push[x][t]; put(x, t, end, (e.tracks === n ? old[t] : old.reduce((a, b) => Math.abs(b - at) < Math.abs(a - at) ? b : a)) - at) } };
  const joint = (x, end, y, n, w) => { const e = L[x]; if (e.tracks <= n) return; for (let t = 0; t < e.tracks; t++) { const at = lane(e.tracks, t) + push[x][t]; let b = null; for (let u = 0; u < n; u++) { if (w && w[u] && e.ways[t] && !(w[u] & e.ways[t])) continue; const o = lane(n, u) + push[y][u]; if (b == null || Math.abs(o - at) < Math.abs(b - at)) b = o } if (b != null) put(x, t, end, b - at) } };
  for (let k = 1; k < L.length; k++) { joint(k - 1, 1, k, L[k].tracks, L[k].ways); joint(k, 0, k - 1, L[k - 1].tracks, L[k - 1].ways) } if (ends[0]) meet(0, 0, ends[0]); if (ends[1]) meet(L.length - 1, 1, ends[1]);
  return { P, ease: [...ease.values()] };
}
/* 今ある線路のはしの、線路ごとの横の位置。back は向きが逆のとき */
function sides(B, o, back) {
  const n = o.tr.length, x = Array.from({ length: n }, (_, t) => lane(n, t)), P = (B.push ||= spreads(B)).get(o.x); if (P) { const e = B.edges[o.x], s = o.end ? track(e.p.map(p => ({ p, r: p[3] }))) : 0; for (const [t, a, b, d, l, m] of P) { const q = s < a - .6 ? (l > 0 ? 1 - (a - s) / l : 0) : s > b + .6 ? (m > 0 ? 1 - (s - b) / m : 0) : 1; if (q > 0 && t < n) x[t] += d * q * q * (3 - 2 * q) } }
  return back ? x.reverse().map(v => -v) : x;
}
function spreads(B) {
  const m = new Map(), t = B.b.subarray(B.tail), T = 'LSS1'; let i = 0; for (; i + 4 <= t.length; i++) if (String.fromCharCode(...t.subarray(i, i + 4)) === T) break; if (i + 4 > t.length) return m;
  const r = new Rd(t, i + 4), v = new DataView(t.buffer, t.byteOffset), f = () => { r.i += 8; return v.getFloat64(r.i - 8, true) }; for (let n = r.u(); n--;) { r.u(); for (let k = r.u(); k--;) { const e = r.u(), s = r.u(), [a, b, d, l0, l1] = [f(), f(), f(), f(), f(), f(), f()]; m.set(e, [...(m.get(e) || []), [s, a, b, d, l0, l1]]) } } return m;
}
/* 曲線を入れた線路の長さ */
function track(q) { let L = 0; for (let i = 1; i < q.length; i++) L += D(q[i - 1].p, q[i].p) / scale((q[i - 1].p[1] + q[i].p[1]) / 2); for (let i = 1; i < q.length - 1; i++) if (q[i].r) { const a = q[i - 1].p, b = q[i].p, c = q[i + 1].p, h = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]), t = Math.min(2.6, Math.abs(Math.atan2(Math.sin(h), Math.cos(h)))); L -= q[i].r * (2 * Math.tan(t / 2) - t) } return Math.max(1, L) }
/* ホームは別々のまま、駅の先で合流する路線（北千住の日比谷線と東武）を、両方そろったときにつなぐ。変えなければ null */
export function merge(net, own = 0) {   // own：今回足す前からあった点の数。どちらかの駅が今回足したものなら、つなぐ
  const base = readNet(net), name = new Map(base.st.map(s => [s.node, s.name])), parts = [];
  for (const [s, a, b] of MERGE) {
    const T = base.st.filter(x => alike(x.name, s) && x.inner), next = x => { const o = []; for (const [m0, i0] of base.nb.get(x.node) || []) { const seen = new Set([x.node, m0]), way = [[m0, i0]], q = [[m0, way]]; while (q.length) { const [m, w] = q.shift(); if (base.stop.has(m)) { o.push([name.get(m), w]); continue } for (const [n, i] of base.nb.get(m) || []) if (!seen.has(n)) { seen.add(n); q.push([n, [...w, [n, i]]]) } } } return o };
    const N = T.map(x => [x, next(x)]), A = N.find(([, n]) => n.some(v => alike(v[0], a)) && !n.some(v => alike(v[0], b))), Z = N.find(([, n]) => n.some(v => alike(v[0], b))); if (!A || !Z || A[0].node < own && Z[0].node < own) continue;
    const way = Z[1].find(v => alike(v[0], b))[1], P = q => base.nodes[q], o0 = P(A[0].node), z0 = P(Z[0].node), k = scale(o0[1]); let pts = [z0.slice(0, 2)], best = null;
    for (let j = 0; j + 1 < way.length; j++) {
      const [m, i] = way[j], e = base.edges[i], p = e.p.map(q => q.slice(0, 2)), rev = e.a === m; if (rev) p.reverse(); pts.push(...(j ? p.slice(1) : p.filter(q => (q[0] - z0[0]) * (P(m)[0] - z0[0]) + (q[1] - z0[1]) * (P(m)[1] - z0[1]) > 0)));
      const d = D(P(m), z0) / k, x = way[j + 1][1], f = base.edges[x]; if (d > 420 && Number.isInteger(P(m)[2]) && (base.at.get(m) || []).length === 2) { best = { m, x, end: f.b === m ? 1 : 0, pts: [...pts] }; break } if (d > 1500) break;
    }
    if (!best) continue; const f = base.edges[best.x], n = P(best.m), w = best.end ? f.p[f.p.length - 2] : f.p[1], l = D(w, n), g = { p: best.pts, s: measure(best.pts) }, all = g.s[g.s.length - 1], [, s0] = near(g, o0),
      /* 相手の線路の片がわを、間をだんだんせまくしながら進んで合流する（途中で交差しないように） */
      side = (q, v) => { const u = at(g, Math.max(0, q - 15)), w = at(g, Math.min(all, q + 15)), h = D(u, w) || 1, c = at(g, q); return [c[0] - (w[1] - u[1]) / h * v * k, c[1] + (w[0] - u[0]) / h * v * k] }, u0 = at(g, 0), u1 = at(g, 60), off = ((u1[0] - u0[0]) * (o0[1] - u0[1]) - (u1[1] - u0[1]) * (o0[0] - u0[0])) / (D(u0, u1) || 1) / k, mid = []; for (let q = s0 + A[0].len / 2 + 70; q < all - 60; q += 30) mid.push(side(q, off * (all - q) / (all - s0)));
    const p = [o0.slice(0, 2), ...mid, n.slice(0, 2)], m = measure(p), L = m[m.length - 1], t = o0[2] > 0 && n[2] > 0 ? 'b' : o0[2] < 0 && n[2] < 0 ? 't' : '', c = { p, s: m, k: t ? [[0, L, t, null]] : [], v: [], n: [[0, L, 2]], x: [], w: [], known: 1, top: 0 };
    const q = at(c, 200), from = openEnds(base, { name: A[0].name, s: 0 }, c, [q[0] - p[0][0], q[1] - p[0][1]], DEFAULTS).find(x => x.st === A[0].node && !x.branch); if (!from) continue;
    try { parts.push(plan(c, [{ name: A[0].name, s: 0, fix: from }, { name: '', s: L, fix: { node: best.m, p: n.slice(0, 2), level: n[2], out: [(n[0] - w[0]) / l, (n[1] - w[1]) / l], end: best.end, x: best.x, tr: f.tr, far: .001, name: '' } }], { xo: 'no', beside: false }, base)) } catch { }
  }
  return parts.length ? encode(parts, net, { leftHand: !base.right }) : null;
}
/* 残りの部分（目印つきの一覧の並び）に、行を足す。add は [目印, 行の並び]。その目印がなければ、決まった順番の所に作る。
   目印の並びが分からないときは null */
function append(tail, tag, add) {
  if (!add.length) return tail; let at = []; const T = TAGS.indexOf(tag), w = new W();
  for (let i = 0; i + 4 <= tail.length; i++) { const c = tail[i]; if (c !== 76 && c !== 66) continue; const k = TAGS.indexOf(String.fromCharCode(c, tail[i + 1], tail[i + 2], tail[i + 3])); if (k >= 0) at.push([k, i]) }
  /* 数値の中に、たまたま目印と同じ並びが出ることがある。目印は決まった順なので、いちばん長くつながる並びだけを使う */
  { const n = at.map(() => 1), p = at.map(() => -1); let e = 0; at.forEach((a, i) => { for (let j = 0; j < i; j++) if (at[j][0] < a[0] && n[j] + 1 > n[i]) { n[i] = n[j] + 1; p[i] = j } if (n[i] >= n[e]) e = i }); const q = []; for (let i = at.length ? e : -1; i >= 0; i = p[i]) q.unshift(at[i]); at = q }
  if (!at.length) return null;
  const has = at.find(a => a[0] === T), nx = at.find(a => a[0] > T), z = nx ? nx[1] : tail.length, i = has ? has[1] : z; let n = 0, a = z; if (has) { const r = new Rd(tail, i + 4); n = r.u(); a = r.i }
  w.t(tag); w.u(n + add.length); for (let k = a; k < z; k++) w.b.push(tail[k]); for (const x of add) for (const v of x) typeof v === 'number' ? w.u(v) : v.f != null ? w.f(v.f) : w.i(v.i);
  const o = new Uint8Array(i + w.b.length + tail.length - z); o.set(tail.subarray(0, i)); o.set(w.b, i); o.set(tail.subarray(z), i + w.b.length); return o;
}
/* 計画（いくつでも）を、今のセーブの線と駅のうしろに足す。base がなければ空のゲームに足す */
export function encode(plans, base = null, { leftHand = true } = {}) {
  const B = readNet(base || blank(leftHand)), out = [], left = !B.right, warn = [];
  const sec = (S, n, f) => { const w = new W(); w.u(S.n + n); out.push(new Uint8Array(w.b), ...(S.raw || [B.b.subarray(S.a, S.z)])); const v = new W(); f(v); out.push(new Uint8Array(v.b)) };
  const N = [], E = [], J = [], late = [], more4 = [], face = [], pushes = [], eases = []; let end = B.maxEnd;
  /* 線路の並び（向き）。1：始点から終点へ、2：逆、0：両方。左側通行の複線は [1,2] */
  const ways = (n, quad) => (n === 1 ? [0] : Array.from({ length: n }, (_, i) => quad === 'line' && n === 4 ? 1 + i % 2 : 2 * i + 1 < n ? 1 : 2 * i + 1 > n ? 2 : 3)).map(w => left || !w || w === 3 ? w : 3 - w), turn = w => w === 1 ? 2 : w === 2 ? 1 : w;
  /* 線路どうしのつなぎ。同じ本数なら並びの順、ちがうときは同じ向きの線路どうし */
  const pair = (n, a, b, wa, wb) => J.push([n, a.length === b.length ? a.map((t, k) => [t, b[k]]) : a.flatMap((t, i) => b.map((q, k) => [!wa[i] || !wb[k] || wa[i] & wb[k], t, q])).filter(x => x[0]).map(x => x.slice(1))]);
  for (const P of plans) {
    const fresh = P.nodes.filter(q => !q.old), idx = new Map(); for (const q of fresh) { idx.set(q, B.N.n + N.length); N.push(q) }
    const nn = q => (idx.has(q) || (idx.set(q, B.N.n + N.length), N.push(q)), idx.get(q));
    const no = i => P.nodes[i].old ? P.nodes[i].old.node : nn(P.nodes[i]), Z = P.edges.length - 1, f = P.nodes[0].old, z = P.nodes[Z + 1].old, quad = P.quad;
    /* 駅の線路の数。複々線がとなりにある駅は4本。つなぐ先のある駅は、つなぐ先に合わせる */
    const want = P.nodes.map((q, i) => q.old ? q.old.tr.length : Math.max(P.edges[i - 1]?.tracks || 0, P.edges[i]?.tracks || 0)), least = [...want], once = new Set(), L = [];
    P.nodes.forEach((q, i) => { if (!q.old) want[i] = Math.max(want[i], q.joint ? 1 : q.y ? Math.min(8, [...q.y[0]].filter(c => c === 't').length) : q.two ? 2 : 1) });
    /* さかい目を置けずに区間の全部を複々線にしたら、その先の駅も4本にそろえる */
    let cuts; for (let again = true; again;) { again = false; cuts = P.edges.map((e, i) => split(P, e, want[i], want[i + 1])); cuts.forEach((c, i) => { if (again) return; for (const [k, x] of [[i, c[0]], [i + 1, c[c.length - 1]]]) if (!P.nodes[k].old && x.tracks > P.edges[i].tracks && want[k] > least[k] && c.length === 1 && !once.has(k)) { once.add(k); want[k] = least[k]; again = true } if (again) return; for (const [k, x] of [[i, c[0]], [i + 1, c[c.length - 1]]]) if (!P.nodes[k].old && want[k] < x.tracks) { want[k] = x.tracks; again = true } }) }
    /* 駅は、線路のつなぎ目ではなく、まっすぐな短い線路の途中に置く（ゲームでホームの位置を線路ごとに変えられる形） */
    const Q = P.nodes.map((q, i) => {
      if (q.old || q.joint) { if (!q.old) q.F = null; return null } const k = scale(q.p[1]), x = cuts[i]?.[0], y = cuts[i - 1]?.[cuts[i - 1].length - 1], pt = z => z === 'a' ? P.nodes[i] : z === 'b' ? P.nodes[i + (x ? 1 : 0)] : z;
      const to = x && (x.pis[0] || pt(x.b)), fr = y && (y.pis[y.pis.length - 1] || (y.a === 'a' ? P.nodes[i - 1] : y.a)), u = to ? [to.p[0] - q.p[0], to.p[1] - q.p[1]] : [q.p[0] - fr.p[0], q.p[1] - fr.p[1]], l = Math.hypot(...u) || 1; u[0] *= k / l; u[1] *= k / l;
      const go = m => [q.p[0] + u[0] * m, q.p[1] + u[1] * m], end = !x || !y, h = (end ? q.len : q.len / 2) + (q.gap?.[1] ?? GAP), hb = h + (q.gap?.[0] ?? GAP) - (q.gap?.[1] ?? GAP), A = { p: y ? go(-hb) : q.p, level: q.level, plain: 1 }, Z = { p: x ? go(h) : q.p, level: q.level, plain: 1 };
      const mid = !y ? EDGE + q.len / 2 : !x ? hb - EDGE - q.len / 2 : hb; q.mid = mid; q.lay = q.y && (u[0] * Math.sin(q.y[1] * rad) + u[1] * Math.cos(q.y[1] * rad) < 0 ? [...q.y[0]].reverse().join('') : q.y[0]); return { A, Z, p: go(!y ? mid : !x ? mid - hb : 0) };
    });
    P.nodes.forEach((q, i) => { if (Q[i]) q.at = Q[i].p; q.half = q.old?.far ? 0 : !i || i === Z + 1 ? q.len : q.len / 2 });
    const lay = i => { const q = P.nodes[i], e = P.edges[i] || P.edges[i - 1], n = want[i]; if (!Q[i]) return; L.push({ ...e, limit: Math.max(P.edges[i]?.limit || 0, P.edges[i - 1]?.limit || 0), tracks: n, pis: [], a: nn(Q[i].A), b: nn(Q[i].Z), A: Q[i].A, B: Q[i].Z, st: q }) }, isl = q => q.y && /tpt/.test(q.y[0]) ? 100 : 0, XO = [];
    P.edges.forEach((e, i) => { lay(i); const C = chop(P, e, cuts[i], P.piece, P.xo?.[i], [isl(P.nodes[i]), isl(P.nodes[i + 1])]); XO.push(...C.xo.map(x => ({ ...x, hsr: e.hsr }))); P.xn = (i ? P.xn : 0) + C.put; for (const x of C) { const A = x.a === 'a' ? Q[i]?.Z : x.a, b = x.b === 'b' ? Q[i + 1]?.A : x.b; L.push({ ...e, ...x, a: A ? nn(A) : no(i), b: b ? nn(b) : no(i + 1), A: A || P.nodes[i], B: b || P.nodes[i + 1] }) } }); lay(Z + 1);
    const seg = new Map(), first = B.E.n + E.length; L.forEach((e, k) => { e.len = track([e.A, ...e.pis, e.B]); e.ends = Array.from({ length: e.tracks }, () => [++end, ++end]); e.ways = ways(e.tracks, quad); if (e.st) e.st.home = B.E.n + E.length + 1; E.push(e); seg.set(e.a, [k ? L[k - 1] : null, e]); if (k) { const p = L[k - 1]; pair(e.a, p.ends.map(t => t[1]), e.ends.map(t => t[0]), p.ways, e.ways) } });
    const SP = spread(L, [f && sides(B, f, !f.end), z && sides(B, z, !!z.end)], left), own = new Map(); for (const [q, j, t, s0, s1, d, l0, l1, v0, v1] of SP.P) { if (!own.has(q)) own.set(q, []); own.get(q).push([first + j, t, ...[s0, s1, d, l0, l1, v0, v1].map(f => ({ f }))]) } for (const [q, v] of own) pushes.push([idx.get(q), v.length, ...v.flat()]);
    const flat = (t, d, len, l, shape) => [t, { i: Math.round(d[0] * 1e4) }, { i: Math.round(d[1] * 1e4) }, { i: 0 }, { i: Math.round(len * 1e4) }, Math.round(l[0] * 1e4), Math.round(l[1] * 1e4), { i: -2147483648 }, { i: 2147483647 }, shape], by = new Map(); for (const o of SP.ease) by.set(o.x, [...(by.get(o.x) || []), flat(o.t, o.d, L[o.x].len, o.l, 1)]); for (const [x, v] of by) eases.push([first + x, v.length, ...v.flat()]);
    /* 渡り線：手前の線路の from 番から、先の線路の to 番へ */
    for (const x of XO) for (const [from, to] of x.p) { const a = nn(x.a), b = nn(x.b), id = [++end, ++end], len = track([x.a, x.b]), d = [lane(x.tracks, from), lane(x.tracks, to)]; J.find(j => j[0] === a)[1].unshift([id[0], seg.get(a)[0].ends[from][1]]); J.find(j => j[0] === b)[1].unshift([id[1], seg.get(b)[1].ends[to][0]]); eases.push([B.E.n + E.length, 1, ...flat(0, d, len, [len, len], 0)]); E.push({ a, b, A: x.a, B: x.b, tracks: 1, pis: [], ends: [id], ways: [0], hsr: x.hsr, xo: 1 }) }
    /* 今ある線路とのつながり。向きが逆の線は、並びも逆になる */
    const y = L[L.length - 1]; if (f) late.push([f.node, f, L[0].ends.map(t => t[0]), L[0].ways]); if (z) late.push([z.node, y.ends.map(t => t[1]), z, y.ways]);
  }
  /* つなぎ先の線路の端に番号がなければ、新しく付ける */
  const fix = new Map(), idOf = o => o.tr.map(t => { if (t.id[o.end]) return t.id[o.end]; if (!fix.has(t)) fix.set(t, [...t.id]); const f = fix.get(t); return f[o.end] ||= ++end });
  for (const [n, a, b, w] of late) { const o = a.tr ? a : b, id = idOf(o), v = o.tr.map(t => t.way), back = a.tr ? !a.end : !!b.end, I = back ? [...id].reverse() : id, V = back ? v.reverse().map(turn) : v; a.tr ? pair(n, I, b, V, w) : pair(n, a, I, w, V) }
  if (fix.size) { const src = B.b.subarray(B.E.a, B.E.z), w = []; let i = 0; for (const [t, id] of [...fix].sort((a, b) => a[0].at - b[0].at)) { const v = new W(); v.u(t.j | (id[0] ? 256 : 0) | (id[1] ? 512 : 0)); for (const x of id) if (x) v.u(x); w.push(src.subarray(i, t.at - B.E.a), new Uint8Array(v.b)); i = t.z - B.E.a } w.push(src.subarray(i)); B.E.raw = w }
  out.push(B.b.subarray(0, B.pre));
  sec(B.N, N.length, w => { let { x, y } = B; for (const q of N) { const a = mm((q.at || q.p)[0]), b = mm((q.at || q.p)[1]); w.i(a - x); w.i(b - y); x = a; y = b; w.i(q.level * 5); w.u(0) } });
  const stop = N.map((q, i) => [q, i]).filter(x => !x[0].plain);
  sec(B.S, stop.length, w => { let k = B.lastS; stop.forEach(([q, i]) => { w.u(B.N.n + i - k); k = B.N.n + i; w.u(4); w.u(0); w.s(q.name) }) });
  /* ホーム。[線路の番号, 面（1 左、2 右、3 両方）] の並び。3つ目からは LPX1、面は LFC1 に書く */
  const plat = q => q.F ? q.F.map((f, t) => [t, f]).filter(x => x[1]) : [0, 0];
  sec(B.P, stop.reduce((a, [q]) => a + Math.min(2, plat(q).length), 0), w => { let k = B.lastK; stop.forEach(([q], i) => { w.u(B.S.n + i - k); k = B.S.n + i; const F = plat(q).slice(0, 2); F.forEach((c, f) => { const t = c[0]; if (f) w.u(0); if (!q.F) { w.u(f); w.u(q.len); return } w.u(f | 2); w.u(q.home); w.u(t); w.u(mm(q.mid)); w.u(q.len) }) }) });
  for (const [q, i] of stop) { if (!q.F) continue; const F = plat(q); if (F.length > 2) more4.push([B.N.n + i, F.length - 2, ...F.slice(2).flatMap(([t]) => [q.home, t, mm(q.mid)])]); face.push([B.N.n + i, F.length, ...F.flat()]) }
  out.push(B.b.subarray(...B.sets));
  sec(B.E, E.length, w => { let pa = B.lastA; for (const e of E) {
    w.i(e.a - pa); w.i(e.b - e.a); pa = e.a; w.u((e.hsr ? 32 : 0) | 256 | (e.xo ? 1024 : 0)); w.u(e.tracks);
    /* 線路ごとに、向きと、両はしの番号 */
    const mate = e.tracks === 1 ? [0] : e.tracks === 2 ? [1, 0] : e.tracks === 4 && e.ways[0] !== e.ways[1] ? [1, 0, 3, 2] : e.ways.map((_, i) => i === e.tracks - 1 - i ? i : e.tracks - 1 - i);
    e.ways.forEach((v, k) => { w.u(mate[k] + 1 << 5 | v); w.u(e.xo ? 960 : 768); w.u(e.ends[k][0]); w.u(e.ends[k][1]) });
    w.u(e.pis.length); let x = mm(e.A.p[0]), y = mm(e.A.p[1]); for (const p of e.pis) { const a = mm(p.p[0]), b = mm(p.p[1]); w.i(a - x); w.i(b - y); x = a; y = b; w.u(mm(p.r || 0)); w.i(p.level * 5) }
  } });
  /* もうつながりのある駅（枝分かれ）は、その行に書き足す */
  const more = new Map(); for (let i = J.length - 1; i >= 0; i--) if (B.rows.has(J[i][0])) { const [n, q] = J.splice(i, 1)[0]; more.set(n, [...(more.get(n) || []), ...q]) }
  if (more.size) { const w = []; let i = B.C.a; for (const [n, q] of [...more].sort((a, b) => B.rows.get(a[0]).at - B.rows.get(b[0]).at)) { const t = B.rows.get(n), r = new Rd(B.b, t.n0); r.u(); const body = r.i; for (let m = 0; m < 2 * t.n; m++) r.u(); const v = new W(), x = new W(); v.u(t.n + q.length); for (const [a, b] of q) { x.u(a); x.u(b) } w.push(B.b.subarray(i, t.n0), new Uint8Array(v.b), B.b.subarray(body, r.i), new Uint8Array(x.b)); i = r.i } w.push(B.b.subarray(i, B.C.z)); B.C.raw = w }
  sec(B.C, J.length, w => { for (const [i, q] of J) { w.u(i); w.u(q.length); for (const [a, b] of q) { w.u(a); w.u(b) } } });
  let tail = B.b.subarray(B.tail); for (const [t, v] of [['LPX1', more4], ['LFC1', face], ['LPS1', E.map((e, i) => [B.E.n + i, e.limit]).filter(e => e[1])], ['LSS1', pushes], ['LTE2', eases]]) { tail = append(tail, t, v); if (!tail) throw new Error('このセーブデータの形式には、まだ対応できていません。ゲームで一度開いて保存し直すと直ることがあります。') } out.push(tail);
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
