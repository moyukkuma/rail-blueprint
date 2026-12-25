/* 鉄道路線図マップの線と駅を、ゲームで「計画」として開けるファイルに変える。
   画面には触らない。ブラウザでも Node でも動く（tools/make.mjs）。 */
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
  const p = [], k = [], v = [], n = []; let base = 0, known = 0;
  for (const [, , i, a, b] of legs) {
    if (i < 0) continue;
    const c = P[i], lo = Math.min(a, b), hi = Math.max(a, b), g = between(c, lo, hi); if (b < a) g.reverse();
    if (p.length) base += D(p[p.length - 1], g[0]) / scale(g[0][1]);
    const f = (x, y) => { const s = Math.max(lo, x), e = Math.min(hi, y); return e <= s ? null : a < b ? [base + s - a, base + e - a] : [base + a - e, base + a - s] };
    for (const [x, y, t, z] of c.q.k || []) { const r = f(x, y); if (r) k.push([...r, t, z]) }
    for (const [x, y, z] of c.q.v || []) { const r = f(x, y); if (r) v.push([...r, z]) }
    for (const [x, y, z] of c.q.n || []) { const r = f(x, y); if (r) n.push([...r, z]) }
    known += (hi - lo) * (c.q.m || 0); base += hi - lo;
    for (const q of g) if (!p.length || D(p[p.length - 1], q) > .5) p.push(q);
  }
  return p.length > 1 ? { p, s: measure(p), k, v, n, known: known / base } : null;
}
/* 駅を、線の上の順番にならべる */
export function along(c, stations) {
  const m = new Map(), L = c.s[c.s.length - 1];
  for (const st of stations) { const [d, s] = near(c, merc(st.ll)); if (d > OFF) continue; const o = m.get(st.name); if (!o || d < o.d) m.set(st.name, { name: st.name, x: st.exchange, d, s: Math.max(0, Math.min(L, s)) }) }
  return [...m.values()].sort((a, b) => a.s - b.s);
}

/* ---- 高さ：トンネルは下、橋・高架は上。駅は平らに、坂はゲームの長さで。いちばん無理のない組み合わせを選ぶ ---- */
const RAMP = 200, STEP = 10, RN = RAMP / STEP, REST = 3;
export function levels(c, flats, o) {
  const N = Math.ceil(c.s[c.s.length - 1] / STEP), want = new Int8Array(N + 1), soft = new Float64Array(N + 1), fix = new Uint8Array(N + 1);
  for (const [t, l, min] of [['b', o.up, o.minB], ['t', -o.down, o.minT]]) if (l) for (const [a, b] of groups(c.k.filter(k => k[2] === t), 25)) if (b - a >= min) for (let i = Math.floor(a / STEP); i <= Math.min(N, Math.ceil(b / STEP)); i++) want[i] = l;
  for (const [a, b] of flats) for (let i = Math.max(0, Math.floor(a / STEP)); i <= Math.min(N, Math.ceil(b / STEP)); i++) fix[i] = 1;
  const lo = -o.down, hi = o.up, W = hi - lo + 1, cost = (i, l) => { const w = want[i]; if (w === l) return 0; if (!w) return Math.abs(l) * (l < 0 ? 1.3 : 1); if (!l) return w > 0 ? 9 : 4; return Math.sign(w) === Math.sign(l) ? 1 : 60 };
  const sag = i => { const a = at(c, i * STEP), b = at(c, (i + RN) * STEP), m = at(c, (i + RN / 2) * STEP), L = D(a, b) || 1; return Math.abs((b[0] - a[0]) * (m[1] - a[1]) - (b[1] - a[1]) * (m[0] - a[0])) / L / scale(m[1]) };
  const cum = Array.from({ length: W }, (_, l) => { const s = new Float64Array(N + 2); for (let i = 0; i <= N; i++) s[i + 1] = s[i] + cost(i, l + lo); return s }), fc = new Uint32Array(N + 2); for (let i = 0; i <= N; i++) fc[i + 1] = fc[i] + fix[i];
  const best = Array.from({ length: N + 1 }, () => new Float64Array(W).fill(Infinity)), prev = Array.from({ length: N + 1 }, () => new Int8Array(W)); best[0].fill(0);
  for (let l = 0; l < W; l++) best[0][l] = cost(0, l + lo);
  const jump = RN + REST;                                   // 坂のあとに短い平らな所を置く
  for (let i = 1; i <= N; i++) for (let l = 0; l < W; l++) {
    best[i][l] = best[i - 1][l] + cost(i, l + lo); prev[i][l] = 0;
    if (i >= jump) for (const d of [-1, 1]) {
      const f = l - d, j = i - jump; if (f < 0 || f >= W || best[j][f] === Infinity || fc[j + RN + 1] - fc[j]) continue;
      const h = j + RN / 2, r = best[j][f] + cum[f][h] - cum[f][j + 1] + cum[l][i + 1] - cum[l][h] + 5 + sag(j) * .8;
      if (r < best[i][l]) { best[i][l] = r; prev[i][l] = d }
    }
  }
  let l = 0; for (let q = 1; q < W; q++) if (best[N][q] < best[N][l]) l = q;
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
export const DEFAULTS = { up: 1, down: 1, minB: 50, minT: 100, platform: 100, tol: 12, speed: true, double: true, pass: 'auto', rmin: 120 };
const mode = (iv, a, b, share) => { const w = {}; let t = 0; for (const [x, y, z] of iv) { const d = Math.min(b, y) - Math.max(a, x); if (d > 0) { w[z] = (w[z] || 0) + d; t += d } } return t >= (b - a) * share ? +Object.keys(w).sort((x, y) => w[y] - w[x])[0] : 0 };
export function plan(c, stops, opt = {}) {
  const o = { ...DEFAULTS, ...opt }, L = c.s[c.s.length - 1], warn = []; let S = stops.map(s => ({ ...s }));
  /* 線の向きが急に変わる所（スイッチバックなど）は、1本の線路にできない */
  for (let s = 100; s < L - 100; s += 20) { const a = at(c, s - 80), b = at(c, s), d = at(c, s + 80), t = Math.atan2(d[1] - b[1], d[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]); if (Math.abs(Math.atan2(Math.sin(t), Math.cos(t))) > 2) throw new Error('線路の向きが逆になる所（スイッチバックなど）があります。その手前までの区間を選んでください。') }
  /* ホームが入らない駅は、ホームを短くするか、とばす */
  const CLR = 30, out = [];
  for (const s of S) { const p = out[out.length - 1]; if (p) { const gap = s.s - p.s, need = x => (p.end ? x : x / 2) + x / 2 + 2 * CLR + 40; let x = o.platform; while (x > 60 && need(x) > gap) x -= 20; if (need(x) > gap) { if (s === S[S.length - 1] && out.length > 1) { warn.push(`「${p.name}」は次の駅と近すぎるため、外しました`); out.pop() } else { warn.push(`「${s.name}」は前の駅と近すぎるため、外しました`); continue } } if (x < o.platform) { p.len = Math.min(p.len, x); s.len = x } } s.len = Math.min(s.len || o.platform, o.platform); s.end = !out.length; out.push(s) }
  if (out.length < 2) throw new Error('駅が2つ以上入る区間を選んでください。'); S = out; S[S.length - 1].end = true;
  /* 駅の両側に、ホームとまっすぐ並ぶ点を置く */
  S.forEach((s, i) => { const h = s.end ? s.len + CLR : s.len / 2 + CLR; s.a = i ? s.s - h : null; s.b = i < S.length - 1 ? s.s + h : null; if (s.end) s.p = at(c, s.s); else { const p = at(c, s.a), q = at(c, s.b); s.p = lerp(p, q, (s.s - s.a) / (s.b - s.a)) } });
  const H = levels(c, S.map(s => [s.a ?? s.s, s.b ?? s.s]), o), nodes = S.map(s => ({ name: s.name, p: s.p, level: H.at(s.s), len: s.len, s: s.s })), edges = [];
  for (let i = 1; i < S.length; i++) {
    const a = S[i - 1].b, b = S[i].a, q = between(c, a, b), qs = measure(q), base = a, held = [], lock = new Set();
    const put = s => { const t = s - base; let j = qs.findIndex(x => x >= t - 1); if (j < 0) j = qs.length - 1; if (Math.abs(qs[j] - t) > 1) { q.splice(j, 0, at(c, s)); qs.splice(j, 0, t); for (let h = 0; h < held.length; h++) if (held[h] >= j) held[h]++ } return j };
    const rs = H.ramps.filter(r => r[0] >= a - 1 && r[1] <= b + 1);
    for (const r of rs) { held.push(put(r[0] - 4)); held.push(put(r[1] + 4)) }
    for (let h = 0; h < held.length; h += 2) lock.add(held[h] + ',' + held[h + 1]);
    /* 駅の点も角になるので、前後の駅をふくめて曲線を決める */
    const all = [S[i - 1].p, ...q, S[i].p], sh = new Set([...lock].map(x => x.split(',').map(v => +v + 1).join(',')));
    const C = corners(all, [1, all.length - 2, ...held.map(h => h + 1)], { ...o, lock: sh }), sa = S[i - 1].s, sb = S[i].s;
    const pis = C.slice(1, -1).map(x => { const s = base + (qs[x.i - 1] ?? 0); return { p: x.p, r: x.r, level: lv(H, rs, s) } });
    const f = curve(all, C.map(x => x.i), radii(all, C.map(x => x.i), o.hsr ? CAPH : CAP, scale(all[0][1])));
    edges.push({ line: f, off: Math.max(...q.map(x => { let d = Infinity; for (let j = 1; j < f.length; j++) d = Math.min(d, D(x, foot(x, f[j - 1], f[j]))); return d })) / scale(all[0][1]), a: i - 1, b: i, pis, from: sa, to: sb, tracks: o.double && mode(c.n, sa, sb, .3) >= 2 ? 2 : 1, limit: o.speed ? mode(c.v, sa, sb, .4) : 0, hsr: !!o.hsr });
  }
  /* 単線の駅：ホームを2つにすると、ゲームがすれ違い用の線路を足す */
  const known = S.some(s => s.x); nodes.forEach((n, i) => { const near = edges.filter(e => e.a === i || e.b === i); n.faces = near.some(e => e.tracks > 1) || o.pass === 'all' || o.pass === 'auto' && (!known || S[i].x || !i || i === S.length - 1) ? 2 : 1 });
  const tight = edges.flatMap(e => e.pis.filter(p => p.r && p.r < 26)).length; if (tight) warn.push(`急すぎる曲線が${tight}か所あり、その区間はゲームで置けないことがあります`);
  return { nodes, edges, warn, levels: H, length: S[S.length - 1].s - S[0].s, from: S[0].s };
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
export const SAVE_LEVEL = 108, BODY = 17;
const mm = v => Math.round(v * 1000);
export function encode(P, { leftHand = true } = {}) {
  const w = new W(), n = P.nodes, [lon, lat] = lonlat(n[0].p); w.t('TWT7'); w.f(+lon.toFixed(4)); w.f(+lat.toFixed(4)); w.u(BODY); w.u(2); w.u(leftHand ? 0 : 1);
  let x = 0, y = 0; w.u(n.length); for (const q of n) { const a = mm(q.p[0]), b = mm(q.p[1]); w.i(a - x); w.i(b - y); x = a; y = b; w.i(q.level * 5); w.u(0) }
  w.u(n.length); n.forEach((q, i) => { w.u(i ? 1 : 0); w.u(4); w.u(0); w.s(q.name) });
  w.u(n.reduce((a, q) => a + q.faces, 0)); n.forEach((q, i) => { w.u(i ? 1 : 0); w.u(0); w.u(q.len); if (q.faces > 1) { w.u(0); w.u(1); w.u(q.len) } });
  w.u(0); w.u(P.edges.length); let pa = 0, end = 0;
  for (const e of P.edges) {
    w.i(e.a - pa); w.i(e.b - e.a); pa = e.a; w.u((e.hsr ? 32 : 0) | 256); w.u(e.tracks);
    /* 線路ごとに、向きと、両はしの番号（1から順） */
    const way = e.tracks === 1 ? [32] : leftHand ? [65, 34] : [66, 33]; e.ends = way.map(v => { w.u(v); w.u(768); w.u(++end); w.u(++end); return [end - 1, end] });
    w.u(e.pis.length); let x = mm(n[e.a].p[0]), y = mm(n[e.a].p[1]); for (const p of e.pis) { const a = mm(p.p[0]), b = mm(p.p[1]); w.i(a - x); w.i(b - y); x = a; y = b; w.u(mm(p.r || 0)); w.i(p.level * 5) }
  }
  /* 駅をはさんだ線路どうしのつながり */
  const joint = []; for (let i = 1; i < P.edges.length; i++) { const a = P.edges[i - 1].ends, b = P.edges[i].ends; joint.push([i, a.length === b.length ? a.map((t, k) => [t[1], b[k][0]]) : a.flatMap(t => b.map(q => [t[1], q[0]]))]) }
  w.u(joint.length); for (const [i, q] of joint) { w.u(i); w.u(q.length); for (const [a, b] of q) { w.u(a); w.u(b) } }
  w.u(0); w.t('LUI1'); w.u(1); w.u(0);
  const lim = P.edges.map((e, i) => [i, e.limit]).filter(e => e[1]); if (lim.length) { w.t('LPS1'); w.u(lim.length); for (const [i, v] of lim) { w.u(i); w.u(v) } }
  w.t('LBN1'); w.u(0); w.t('LEK1'); w.u(0); return new Uint8Array(w.b);
}
/* サンドボックスのファイルにする（ランキングには載らない） */
export function save(net) {
  const h = new TextEncoder().encode(JSON.stringify({ game: 'anitabuilder', format: 1, city: 'nyc', region: 'northeast', level: SAVE_LEVEL, clock: 86400 + 7 * 3600, cash: 10000, ledger: [], mode: 'sandbox' }));
  const o = new Uint8Array(8 + h.length + net.length); o.set([84, 87, 71, 49]); new DataView(o.buffer).setUint32(4, h.length, true); o.set(h, 8); o.set(net, 8 + h.length); return o;
}
export const gzip = async b => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
