// Rally Pro — footwork by motion matching: the legs play real movement filmed between shots (js/footdata.js), picked a few
// times a second as the frame whose own movement best matches where the game is taking the player over the next half second
// and whose feet are where his are now; changed over with a short cross-fade.
// A pose here is the nineteen joints in the net's frame (x to his right, y up, z toward the net; origin under his hips; metres
// for a 1.85 m man). Every clip is also used mirrored (left for right), so a shuffle to the right is one to the left.
import { FOOT, FOOT_FPS, FOOT_JOINTS } from './footdata.js';

const NJ = FOOT_JOINTS.length, N3 = NJ * 3, JI = Object.fromEntries(FOOT_JOINTS.map((n, i) => [n, i]));
const SWAP = FOOT_JOINTS.map(n => JI[n[0] === 'l' && JI['r' + n.slice(1)] != null ? 'r' + n.slice(1) : n[0] === 'r' && JI['l' + n.slice(1)] != null ? 'l' + n.slice(1) : n]);
const T1 = Math.round(0.25 * FOOT_FPS), T2 = Math.round(0.5 * FOOT_FPS), SM = 2;

function build() {
  const clips = [];
  for (const c of FOOT) for (const mir of [false, true]) {
    const n = c.n, P = new Float32Array(n * N3), root = new Float32Array(n * 2), plant = new Uint8Array(n * 2);
    for (let f = 0; f < n; f++) {
      const src = c.P[f];
      for (let j = 0; j < NJ; j++) { const s = mir ? SWAP[j] : j; P[f * N3 + j * 3] = (mir ? -1 : 1) * src[s * 3]; P[f * N3 + j * 3 + 1] = src[s * 3 + 1]; P[f * N3 + j * 3 + 2] = src[s * 3 + 2]; }
      root[f * 2] = (mir ? -1 : 1) * c.root[f * 2]; root[f * 2 + 1] = c.root[f * 2 + 1];
      plant[f * 2] = c.plant[f * 2 + (mir ? 1 : 0)]; plant[f * 2 + 1] = c.plant[f * 2 + (mir ? 0 : 1)];
    }
    clips.push({ id: c.id + (mir ? 'm' : ''), src: c.src, kind: c.kind, n, P, root, plant, swing: c.swing });
  }
  // features of every frame a match may start from: the hips' velocity now, where they are 0.25 s and 0.5 s on, the feet about the hips and their velocities
  const feat = [], at = [];
  const vel = (c, f) => { const a = Math.max(0, f - SM), b = Math.min(c.n - 1, f + SM); return [(c.root[b * 2] - c.root[a * 2]) * FOOT_FPS / (b - a), (c.root[b * 2 + 1] - c.root[a * 2 + 1]) * FOOT_FPS / (b - a)]; };
  for (let ci = 0; ci < clips.length; ci++) { const c = clips[ci];
    c.v = new Float32Array(c.n * 2); for (let f = 0; f < c.n; f++) { const v = vel(c, f); c.v[f * 2] = v[0]; c.v[f * 2 + 1] = v[1]; }
    for (let f = SM; f < c.n - T2 - 6; f++) { if (c.swing[f]) continue;
      feat.push(fvec(c, f)); at.push([ci, f]); } }
  const D = feat[0].length, mu = new Float64Array(D), sd = new Float64Array(D);
  for (const x of feat) for (let d = 0; d < D; d++) mu[d] += x[d] / feat.length;
  for (const x of feat) for (let d = 0; d < D; d++) sd[d] += (x[d] - mu[d]) ** 2 / feat.length;
  for (let d = 0; d < D; d++) sd[d] = Math.sqrt(sd[d]) + 1e-3;
  // the groups' weights: the movement to come counts most; the feet keep the step pattern unbroken
  const W = [1.2, 1.2, 1.0, 1.0, 1.0, 1.0, 0.6, 0.6, 0.6, 0.6, 0.35, 0.35, 0.35, 0.35];
  // velocities share one scale, as do the feet's places: scaled dimension by dimension, a clip that hardly moves along the court made every small step forward or back look large
  const grp = [[0, 1], [2, 3], [4, 5], [6, 7, 8, 9], [10, 11, 12, 13]];
  for (const g of grp) { let s = 0; for (const d of g) s += sd[d] / g.length; for (const d of g) sd[d] = s; }
  const F = new Float32Array(feat.length * D); feat.forEach((x, i) => { for (let d = 0; d < D; d++) F[i * D + d] = (x[d] - mu[d]) / sd[d] * W[d]; });
  return { clips, F, at, D, mu, sd, W };
}
function fvec(c, f) {
  const r = (g) => [c.root[g * 2] - c.root[f * 2], c.root[g * 2 + 1] - c.root[f * 2 + 1]], o = f * N3, o2 = Math.min(c.n - 1, f + 1) * N3, o0 = Math.max(0, f - 1) * N3;
  const fv = (j, q) => (c.P[o2 + j * 3 + q] - c.P[o0 + j * 3 + q]) * FOOT_FPS / 2 + (q === 0 ? c.v[f * 2] : c.v[f * 2 + 1]);   // the foot over the court, not about the hips
  return [c.v[f * 2], c.v[f * 2 + 1], ...r(f + T1), ...r(f + T2),
    c.P[o + JI.lankle * 3], c.P[o + JI.lankle * 3 + 2], c.P[o + JI.rankle * 3], c.P[o + JI.rankle * 3 + 2],
    fv(JI.lankle, 0), fv(JI.lankle, 2), fv(JI.rankle, 0), fv(JI.rankle, 2)];
}
let DB = null;
const lerp = (a, b, t) => a + (b - a) * t, clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export class Footwork {
  constructor() { if (!DB) DB = build(); this.db = DB; this.cur = null; this.old = null; this.fadeT = 0; this.fade = 0.2; this.searchT = 0; this.P = new Float32Array(N3); this.Q = new Float32Array(N3); this.plant = [0, 0]; this.last = null; }
  get size() { return this.db.at.length; }
  // the pose of clip c at (fractional) frame f, Catmull-Rom between frames
  sample(c, f, out) {
    const n = c.n, x = clamp(f, 0, n - 1), i = Math.min(n - 2, Math.floor(x)), w = x - i, w2 = w * w, w3 = w2 * w, P = c.P;
    const a = Math.max(0, i - 1) * N3, b = i * N3, d = (i + 1) * N3, e = Math.min(n - 1, i + 2) * N3;
    for (let k = 0; k < N3; k++) out[k] = 0.5 * (2 * P[b + k] + (P[d + k] - P[a + k]) * w + (2 * P[a + k] - 5 * P[b + k] + 4 * P[d + k] - P[e + k]) * w2 + (3 * P[b + k] - P[a + k] - 3 * P[d + k] + P[e + k]) * w3);
    return out;
  }
  // the query: velocity now (net frame, m/s for a 1.85 m body), where he will be 0.25 s and 0.5 s on (about where he is now)
  search(v, d1, d2) {
    const db = this.db, D = db.D, q = new Float32Array(D);
    let feet = [0, -0.0, 0, 0, 0, 0, 0, 0];
    if (this.cur) { const c = this.cur.c, f = Math.round(clamp(this.cur.f, SM, c.n - 1 - SM)), x = fvec(c, Math.min(f, c.n - 2)); feet = x.slice(6); }
    const raw = [v[0], v[1], d1[0], d1[1], d2[0], d2[1], ...feet], has = !!this.cur;
    for (let d = 0; d < D; d++) q[d] = (raw[d] - db.mu[d]) / db.sd[d] * db.W[d];
    const F = db.F; let best = -1, bc = 1e9;
    for (let i = 0, o = 0; i < db.at.length; i++, o += D) { let s = 0; for (let d = 0; d < (has ? D : 6); d++) { const z = F[o + d] - q[d]; s += z * z; if (s > bc) break; } if (s < bc) { bc = s; best = i; } }
    // the cost of going on as it is, for comparison
    let curC = 1e9;
    if (this.cur) { const c = this.cur.c, f = Math.round(this.cur.f); if (f >= SM && f < c.n - T2 - 6 && !c.swing[f]) { const x = fvec(c, f); curC = 0; for (let d = 0; d < D; d++) { const z = (x[d] - db.mu[d]) / db.sd[d] * db.W[d] - q[d]; curC += z * z; } } }
    return { best, bc, curC };
  }
  // dt; v: velocity now (net frame); d1, d2: displacement expected 0.25 s and 0.5 s on. Returns the pose (net frame, about the hips).
  update(dt, v, d1, d2) {
    this.searchT -= dt;
    const speed = Math.hypot(v[0], v[1]);
    // (and at once where the clip comes to a swing of the racket: the arms would swing at nothing)
    if (!this.cur || this.searchT <= 0 || this.cur.f >= this.cur.c.n - 2 || this.cur.c.swing[Math.round(this.cur.f)]) {
      this.searchT = 0.1;
      const r = this.search(v, d1, d2);
      const near = this.cur && r.best >= 0 && this.db.clips[this.db.at[r.best][0]] === this.cur.c && Math.abs(this.db.at[r.best][1] - this.cur.f) < 12;
      if (r.best >= 0 && !near && (r.bc < r.curC * 0.85 || this.cur == null || this.cur.f >= this.cur.c.n - T2 - 6 || this.cur.c.swing[Math.round(this.cur.f)])) {
        const [ci, f] = this.db.at[r.best];
        if (this.cur) { this.old = this.cur; this.fadeT = this.fade; }
        this.cur = { c: this.db.clips[ci], f }; this.last = { id: this.cur.c.id, f, cost: +r.bc.toFixed(2), cur: +r.curC.toFixed(2) };
      }
    }
    // played at the pace the game moves him: the clip's own speed against his, within limits
    const adv = (s) => { const c = s.c, f = Math.round(clamp(s.f, 0, c.n - 1)), cs = Math.hypot(c.v[f * 2], c.v[f * 2 + 1]); const rate = cs > 0.6 && speed > 0.3 ? clamp(speed / cs, 0.75, 1.35) : 1; s.f = Math.min(c.n - 1, s.f + dt * FOOT_FPS * rate); };
    adv(this.cur); this.sample(this.cur.c, this.cur.f, this.P);
    const fi = Math.round(this.cur.f); this.plant[0] = this.cur.c.plant[fi * 2]; this.plant[1] = this.cur.c.plant[fi * 2 + 1];
    if (this.old && this.fadeT > 0) { adv(this.old); this.sample(this.old.c, this.old.f, this.Q); this.fadeT -= dt; const k = clamp(this.fadeT / this.fade, 0, 1), s = k * k * (3 - 2 * k);
      for (let i = 0; i < N3; i++) this.P[i] = lerp(this.P[i], this.Q[i], s); if (s > 0.5) { const fo = Math.round(this.old.f); this.plant[0] = this.old.c.plant[fo * 2]; this.plant[1] = this.old.c.plant[fo * 2 + 1]; } }
    else this.old = null;
    return this.P;
  }
  // a clip played straight through (the lab): its pose and its hips' place on the court at time t
  playClip(i, t, out) { const c = this.db.clips[i], f = clamp(t * FOOT_FPS, 0, c.n - 1), k = Math.min(c.n - 2, Math.floor(f)), w = f - k; this.sample(c, f, out);
    const fi = Math.round(f); this.plant[0] = c.plant[fi * 2]; this.plant[1] = c.plant[fi * 2 + 1];
    return { x: lerp(c.root[k * 2], c.root[k * 2 + 2], w), z: lerp(c.root[k * 2 + 1], c.root[k * 2 + 3], w), dur: (c.n - 1) / FOOT_FPS, id: c.id, src: c.src, kind: c.kind }; }
}
