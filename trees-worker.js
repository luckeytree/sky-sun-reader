// Finds trees in laser survey points (USGS 3DEP). Plain math, no page and no network, so it can run in a worker and in tests.
(function (g) {
  'use strict';
  var FT = 0.3048, C = 0.5; // half-meter cells
  // P: {n, x, y (meters east and north of the middle), z (meters), c (class), r (return), k (returns in the pulse)}. half: meters from the middle to the edge.
  // roofs: building outlines in the same meters. Used only where the survey didn't sort buildings from trees.
  function find(P, half, roofs) {
    var N = Math.round(2 * half / C), S = N * N, i, j, k, at = new Int32Array(P.n), M = Math.ceil(N / 2);
    for (i = 0; i < P.n; i++) { var a = Math.floor((P.x[i] + half) / C), b = Math.floor((half - P.y[i]) / C); at[i] = a < 0 || b < 0 || a >= N || b >= N || P.c[i] === 7 || P.c[i] === 18 ? -1 : b * N + a; }
    // the ground: an average per meter, with the holes under houses and trees filled from their edges
    var gs = new Float64Array(M * M), gn = new Int32Array(M * M), leaf = 0, any = 0;
    for (i = 0; i < P.n; i++) { if (at[i] < 0) continue; any++; if (P.c[i] === 5) leaf++; if (P.c[i] === 2) { k = (at[i] / N >> 1) * M + (at[i] % N >> 1); gs[k] += P.z[i]; gn[k]++; } }
    var G = new Float64Array(M * M), have = new Uint8Array(M * M), left = 0; for (k = 0; k < M * M; k++) if (gn[k]) { G[k] = gs[k] / gn[k]; have[k] = 1; } else left++;
    if (left === M * M) return { trees: [], points: any, why: 'no ground' };
    while (left) { var add = []; for (k = 0; k < M * M; k++) { if (have[k]) continue; var s = 0, n = 0, q = k % M, w = k / M | 0; for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) { var qx = q + dx, qy = w + dy; if (qx >= 0 && qy >= 0 && qx < M && qy < M && have[qy * M + qx]) { s += G[qy * M + qx]; n++; } } if (n) add.push(k, s / n); } for (i = 0; i < add.length; i += 2) { G[add[i]] = add[i + 1]; have[add[i]] = 1; left--; } }
    // how high the leaves reach in each cell
    var sorted = leaf > 500, H = new Float32Array(S), cnt = new Float32Array(S), mul = new Float32Array(S);
    for (i = 0; i < P.n; i++) { k = at[i]; if (k < 0) continue; var h = P.z[i] - G[(k / N >> 1) * M + (k % N >> 1)]; if (h > 45) continue; if (sorted ? P.c[i] >= 3 && P.c[i] <= 5 : P.c[i] !== 2 && P.c[i] !== 6 && P.c[i] !== 9) { if (h > H[k]) H[k] = h; } if (h > 2) { cnt[k]++; if (P.k[i] > 1 && P.r[i] < P.k[i]) mul[k]++; } }
    if (!sorted) { // light passes through leaves and bounces more than once, and a roof gives one clean bounce
      var A = blur(cnt, N, 3), B = blur(mul, N, 3), keep = new Uint8Array(S); for (k = 0; k < S; k++) keep[k] = A[k] > 0 && B[k] / A[k] > 0.3 ? 1 : 0;
      (roofs || []).forEach(function (R) { var x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; R.forEach(function (p) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }); for (var b = Math.max(0, Math.floor((half - y1 - 1) / C)); b < Math.min(N, (half - y0 + 1) / C); b++) for (var a = Math.max(0, Math.floor((x0 - 1 + half) / C)); a < Math.min(N, (x1 + 1 + half) / C); a++) { var X = -half + C * (a + 0.5), Y = half - C * (b + 0.5), d = near(X, Y, R); k = b * N + a; if (d < 1 && !(B[k] / A[k] > 0.55)) keep[k] = 0; } }); // a thick crown over a roof still counts
      var open = new Uint8Array(S); for (k = 0; k < S; k++) { q = k % N; w = k / N | 0; open[k] = keep[k] && (!q || keep[k - 1]) && (q === N - 1 || keep[k + 1]) && (!w || keep[k - N]) && (w === N - 1 || keep[k + N]) ? 1 : 0; }
      for (k = 0; k < S; k++) { q = k % N; w = k / N | 0; if (!(open[k] || q && open[k - 1] || q < N - 1 && open[k + 1] || w && open[k - N] || w < N - 1 && open[k + N])) H[k] = 0; }
    }
    for (k = N + 1; k < S - N - 1; k++) if (H[k] < 1 && k % N && k % N < N - 1) { var L = [H[k - 1], H[k + 1], H[k - N], H[k + N], H[k - N - 1], H[k - N + 1], H[k + N - 1], H[k + N + 1]].sort(function (a, b) { return a - b; }); if (L[3] > 1) H[k] = L[3]; }
    // tops, then every leafy cell joins the top it slopes up to
    var T = blur(blur(H, N, 1), N, 1), low = 8 * FT, tops = [], lab = new Int32Array(S);
    for (k = 0; k < S; k++) { if (T[k] <= low) continue; q = k % N; w = k / N | 0; var R0 = Math.min(9, Math.max(4, Math.round((1 + 0.12 * T[k]) / C))), top = true; for (dy = -R0; dy <= R0 && top; dy++) for (dx = -R0; dx <= R0; dx++) { if (dx * dx + dy * dy > R0 * R0) continue; qx = q + dx; qy = w + dy; if (qx < 0 || qy < 0 || qx >= N || qy >= N) continue; j = qy * N + qx; if (T[j] > T[k] || T[j] === T[k] && j < k) { top = false; break; } } if (top) { tops.push(k); lab[k] = tops.length; } }
    var order = []; for (k = 0; k < S; k++) if (H[k] > low || lab[k]) order.push(k); order.sort(function (a, b) { return T[b] - T[a]; });
    var on = new Uint8Array(S); order.forEach(function (k) { on[k] = 1; });
    var up = tops.map(function (_, i) { return i + 1; }), root = function (a) { while (up[a - 1] !== a) a = up[a - 1]; return a; }, peak = tops.map(function (k) { return T[k]; });
    order.forEach(function (k) { q = k % N; w = k / N | 0; var best = lab[k], bh = -1; [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]].forEach(function (d) { var x = q + d[0], y = w + d[1], m = y * N + x; if (x < 0 || y < 0 || x >= N || y >= N || !lab[m]) return; if (!best || (!tops.includes(k) && T[m] > bh)) { best = lab[m]; bh = T[m]; }
        if (lab[k] && lab[m] !== lab[k]) join(lab[k], lab[m], T[k]); }); if (!lab[k] && best) { lab[k] = best; [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) { var x = q + d[0], y = w + d[1], m = y * N + x; if (x >= 0 && y >= 0 && x < N && y < N && lab[m] && lab[m] !== best) join(best, lab[m], T[k]); }); } });
    function join(a, b, saddle) { a = root(a); b = root(b); if (a === b) return; var ka = tops[a - 1], kb = tops[b - 1], d = Math.hypot(ka % N - kb % N, (ka / N | 0) - (kb / N | 0)) * C, m = Math.min(peak[a - 1], peak[b - 1]); if (saddle > 0.9 * m && d < 2 + 0.22 * m) { if (peak[a - 1] >= peak[b - 1]) up[b - 1] = a; else up[a - 1] = b; } } // two bumps on one crown
    var W = {}; for (k = 0; k < S; k++) { if (!lab[k] || !on[k]) continue; j = root(lab[k]); (W[j] = W[j] || []).push(k); }
    var out = []; Object.keys(W).forEach(function (j) { var L = W[j], hs = L.map(function (k) { return H[k]; }).sort(function (a, b) { return a - b; }), t = hs[Math.floor(hs.length * 0.98)] || 0, x = 0, y = 0, n = 0; L.forEach(function (k) { if (H[k] < Math.max(low, 0.35 * t)) return; x += k % N; y += k / N | 0; n++; }); if (n * C * C < 4 || t < low) return; x = -half + C * (x / n + 0.5); y = half - C * (y / n + 0.5); out.push({ x: x / FT, y: -y / FT, r: Math.sqrt(n * C * C / Math.PI) / FT, tall: Math.round(t / FT) }); });
    out.sort(function (a, b) { return b.r - a.r; }); out = out.filter(function (t, i) { return t.r >= 7 || !out.slice(0, i).some(function (b) { return b.r > t.r * 1.5 && Math.hypot(b.x - t.x, b.y - t.y) < b.r + t.r * 0.6; }); }); // scraps along the edge of a bigger crown
    // how tall a building is: the high part of its roof, from points well inside the outline
    function roof(R) { var L = [], x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; R.forEach(function (p) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }); for (var i = 0; i < P.n; i++) { if (at[i] < 0 || P.c[i] === 2 || P.k[i] > 1 || P.c[i] >= 3 && P.c[i] <= 5 || P.x[i] < x0 || P.x[i] > x1 || P.y[i] < y0 || P.y[i] > y1 || near(P.x[i], P.y[i], R)) continue; var h = P.z[i] - G[(at[i] / N >> 1) * M + (at[i] % N >> 1)]; if (h > 1.5) L.push(h); } if (L.length < 40) return null; L.sort(function (a, b) { return a - b; }); var t = Math.round(L[Math.floor(L.length * 0.95)] / FT); return t >= 6 && t <= 60 ? t : null; }
    return { roof: roof, trees: out.sort(function (a, b) { return b.tall - a.tall; }), points: any, sorted: sorted };
  }
  function near(x, y, R) { var inn = false, d = 1e9; for (var i = 0, j = R.length - 1; i < R.length; j = i++) { var a = R[j], b = R[i]; if ((b[1] > y) !== (a[1] > y) && x < (a[0] - b[0]) * (y - b[1]) / (a[1] - b[1]) + b[0]) inn = !inn; var l = Math.pow(b[0] - a[0], 2) + Math.pow(b[1] - a[1], 2), t = l ? Math.max(0, Math.min(1, ((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) / l)) : 0; d = Math.min(d, Math.hypot(x - a[0] - t * (b[0] - a[0]), y - a[1] - t * (b[1] - a[1]))); } return inn ? 0 : d; }
  function blur(A, N, r) { var B = new Float32Array(A.length), D = new Float32Array(A.length), x, y, s, n = 2 * r + 1; for (y = 0; y < N; y++) for (s = 0, x = -r; x < N; x++) { if (x + r < N) s += A[y * N + x + r]; if (x - r - 1 >= 0) s -= A[y * N + x - r - 1]; if (x >= 0) B[y * N + x] = s / n; } for (x = 0; x < N; x++) for (s = 0, y = -r; y < N; y++) { if (y + r < N) s += B[(y + r) * N + x]; if (y - r - 1 >= 0) s -= B[(y - r - 1) * N + x]; if (y >= 0) D[y * N + x] = s / n; } return D; }
  g.YardTrees = { find: find };
})(typeof window !== 'undefined' ? window : globalThis);
// Reads the part of a public laser survey around one yard and answers with the trees in it. trees.js is joined on above this when the site is built.
// Surveys: USGS 3DEP point clouds on the AWS open data bucket (public domain). Index of what covers where: web/laz/surveys.json.
/* global importScripts, createLazPerf, YardTrees */
'use strict';
importScripts('laz/laz.js');
var BASE = 'https://s3-us-west-2.amazonaws.com/usgs-lidar-public/', MOST = 1600000; // points
onmessage = async function (e) {
  try { postMessage(await go(e.data)); } catch (x) { postMessage({ done: true, error: x && x.none ? 'none' : 'down', detail: String(x && x.message || x) }); }
};
function say(n, of) { postMessage({ part: n, of: of }); }
async function get(u) { var c = new AbortController(), t = setTimeout(function () { c.abort(); }, 30000); try { var r = await fetch(u, { signal: c.signal }); if (!r.ok) throw new Error(r.status + ' ' + u); return await r.arrayBuffer(); } finally { clearTimeout(t); } }
async function json(u) { return JSON.parse(new TextDecoder().decode(await get(u))); }
function within(x, y, R) { var inn = false; for (var i = 0, j = R.length - 1; i < R.length; j = i++) { var a = R[j], b = R[i]; if ((b[1] > y) !== (a[1] > y) && x < (a[0] - b[0]) * (y - b[1]) / (a[1] - b[1]) + b[0]) inn = !inn; } return inn; }
async function go(q) {
  var S = (await json('laz/surveys.json')).filter(function (s) { return s[2].some(function (R) { return within(q.lon, q.lat, R); }); }); if (!S.length) throw { none: true };
  var cos = Math.cos(q.lat * Math.PI / 180), cx = q.lon * 20037508.342789244 / 180, cy = Math.log(Math.tan((90 + q.lat) * Math.PI / 360)) * 6378137, half = q.reach + 8, h = half / cos, lp = null, last = null;
  for (var i = 0; i < Math.min(3, S.length); i++) {
    try {
      var P = await points(S[i][0]); if (P.n / (4 * half * half) < 1.5) continue; // too thin to see a tree in
      var got = YardTrees.find(P, half, null); if (got.why) continue;
      if (!got.sorted) got = YardTrees.find(P, half, await roofs());
      return { done: true, year: S[i][1], trees: got.trees, houses: (q.houses || []).map(function (o) { return { id: o.id, tall: got.roof(o.pts.map(function (p) { return [p[0] * 0.3048, -p[1] * 0.3048]; })) }; }).filter(function (o) { return o.tall; }) };
    } catch (x) { last = x; }
  }
  if (last) throw last; throw { none: true };
  async function points(name) {
    var at = BASE + name + '/', B = (await json(at + 'ept.json')).bounds, todo = ['0-0-0-0'], N = [];
    while (todo.length) { var H = await json(at + 'ept-hierarchy/' + todo.pop() + '.json'); Object.keys(H).forEach(function (k) { var p = k.split('-').map(Number), s = (B[3] - B[0]) / Math.pow(2, p[0]), x = B[0] + p[1] * s, y = B[1] + p[2] * s; if (x < cx + h && x + s > cx - h && y < cy + h && y + s > cy - h) { if (H[k] === -1) todo.push(k); else if (H[k] > 0) N.push([k, H[k], p[0]]); } }); }
    N.sort(function (a, b) { return a[2] - b[2]; }); var sum = 0; N = N.filter(function (n) { sum += n[1]; return sum < MOST; });
    var done = 0, F = []; say(0, N.length);
    for (var a = 0; a < N.length; a += 6) F = F.concat(await Promise.all(N.slice(a, a + 6).map(async function (n) { var f = await get(at + 'ept-data/' + n[0] + '.laz'); say(++done, N.length); return f; })));
    if (!lp) lp = await createLazPerf({ locateFile: function () { return 'laz/laz.wasm'; } });
    var X = [], Yy = [], Z = [], C = [], R = [], K = [];
    F.forEach(function (f) {
      var u = new Uint8Array(f), d = new DataView(f), sc = [131, 139, 147].map(function (o) { return d.getFloat64(o, true); }), of = [155, 163, 171].map(function (o) { return d.getFloat64(o, true); }), more = (u[104] & 63) >= 6;
      var z = new lp.LASZip(), fp = lp._malloc(u.length); lp.HEAPU8.set(u, fp); z.open(fp, u.length); var n = z.getCount(), pp = lp._malloc(z.getPointLength());
      for (var i = 0; i < n; i++) { z.getPoint(pp); var v = new DataView(lp.HEAPU8.buffer, pp, 20), x = (v.getInt32(0, true) * sc[0] + of[0] - cx) * cos, y = (v.getInt32(4, true) * sc[1] + of[1] - cy) * cos; if (x < -half || x >= half || y < -half || y >= half) continue; var b = v.getUint8(14); X.push(x); Yy.push(y); Z.push(v.getInt32(8, true) * sc[2] + of[2]); C.push(more ? v.getUint8(16) : v.getUint8(15) & 31); R.push(more ? b & 15 : b & 7); K.push(more ? b >> 4 : b >> 3 & 7); }
      lp._free(pp); lp._free(fp); z.delete();
    });
    return { n: X.length, x: X, y: Yy, z: Z, c: C, r: R, k: K };
  }
  async function roofs() { // the same building outlines the map uses
    try {
      var k = half / 111320, kx = k / cos, j = await json('https://services.arcgis.com/P3ePLMYs2RVChkJx/arcgis/rest/services/MSBFP2/FeatureServer/0/query?where=1%3D1&geometry=' + [q.lon - kx, q.lat - k, q.lon + kx, q.lat + k].join(',') + '&geometryType=esriGeometryEnvelope&inSR=4326&outSR=4326&spatialRel=esriSpatialRelIntersects&outFields=OBJECTID&f=json');
      return (j.features || []).filter(function (f) { return f.geometry && f.geometry.rings; }).map(function (f) { return f.geometry.rings[0].map(function (p) { return [(p[0] - q.lon) * 111320 * cos, (p[1] - q.lat) * 111320]; }); });
    } catch (x) { return []; }
  }
}
