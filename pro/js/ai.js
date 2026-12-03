// Rally Pro — the computer player. It reads the incoming ball with the same physics the
// ball obeys, runs to a contact point it can actually reach, and picks a shot from where
// both players are standing. Nothing here is told the outcome: errors come from the
// engine's execution model, so a stretched AI misses for the same reason a human does.
import { COURT, clamp, lerp, netHeightAt, inCourt, inServiceBox, BALL } from './physics.js';
import { TIMING, REACH, reachFor, serveTarget, WALK_K } from './sim.js';
import { TACTIC } from './mind.js';

// Tactical dials. Margins are metres inside the lines; the first of each pair is a cautious
// player, the second an all-out attacker.
export const AIT = {
  atkComfort: 0.5, atkDepth: 12.2, atkRoll: 0.45,
  atkX0: 1.00, atkX1: 0.70, atkD0: 3.0, atkD1: 2.3, atkP0: 0.90, atkP1: 1.0,
  neuX0: 1.7, neuX1: 1.15, neuD0: 3.1, neuD1: 2.1, neuP0: 0.50, neuP1: 0.70,
};

export class AI {
  constructor(o = {}) {
    this.seen = null; this.plan = null; this.reactAt = 0;
    this.recover = null; this.serveDelay = 2; this.swingAt = null;
    this.human = !!o.human;          // drive a human-side player (demo / full assist)
    this.goNet = false;
  }

  update(m, i, dt) {
    const p = m.players[i], s = m.score;
    p.move.x = 0; p.move.z = 0;
    switch (m.phase) {
      case 'between': case 'over': case 'done':
        if (m.phase !== 'between') { this.plan = null; this.seen = null; break; }
        if (p.spot) this.goTo(p, p.spot.x, p.spot.z);
        this.serveDelay = (2.2 + m.rng.u() * 2.5) * m.pace + 0.4; this.intent = null; this.goNet = false;
        break;
      case 'ready':
        if (p.spot) this.goTo(p, p.spot.x, p.spot.z);
        if (s.server === i && m.phaseT > (m.quick ? (m.ritual ? m.ritual.end : 1.3) : Math.max(this.serveDelay, m.ritual ? m.ritual.end : 0))) {
          this.intent = this.planServe(m, i);
          if (m.toss(i)) this.swingAt = m.tossIdeal - TIMING.serveSwing + m.rng.g() * 0.012;
        }
        break;
      case 'toss':
        if (s.server === i && p.stroke && p.stroke.tc == null && m.t >= this.swingAt) {
          m.serveSwing(i, this.intent); p.stroke.auto = true;
        }
        break;
      case 'live': this.rally(m, i); break;
    }
  }

  goTo(p, tx, tz, eps) {
    const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
    p.goDist = d;                                    // (for the figure only: a long run starts with a turn, a short move is shuffled)
    if (d < (eps || 0.06)) return;
    const top = p.prof.speed * (p.walk ? WALK_K : 1);
    const v = Math.min(top, Math.sqrt(2 * p.prof.accel * 0.85 * d) + 0.2);
    p.move.x = dx / d * v / top; p.move.z = dz / d * v / top;
  }

  // ---------- serving ----------
  planServe(m, i) {
    const p = m.players[i], prof = p.prof, r = m.rng, first = m.score.serveNum === 1, deuce = m.deuceSide;
    const wb = prof.wideBias, st = prof.style, tb = st && (first ? st.sv : st.sv2);
    let wT = 0.45 - (wb - 0.5) * 0.6, wW = 0.36 + (wb - 0.5) * 0.6, wB = 0.19;
    if (!first) { wT -= 0.08; wW -= 0.10; wB += 0.18; }
    // (where he really serves, court by court, first and second: data.js STYLE)
    if (tb) { const o = deuce ? 0 : 3; wW = tb[o]; wB = tb[o + 1]; wT = tb[o + 2]; }
    const u = r.u() * (wT + wW + wB);
    const spot = u < wT ? 'T' : u < wT + wW ? 'wide' : 'body';
    let type;
    if (first) {
      // the slider out wide is a right-hander's deuce-court serve and a left-hander's ad-court one
      const sliceWide = spot === 'wide' && (deuce === (p.hs > 0));
      type = r.u() < (sliceWide ? 0.55 : 0.14) ? 'slice' : 'flat';
    } else type = r.u() < 0.84 ? 'kick' : 'slice';
    // big servers paint the lines on a first serve; everyone keeps the second well inside
    const tg = serveTarget(p.sgn, deuce, spot, first ? lerp(0.62, 0.36, prof.aceAim == null ? 0.4 : prof.aceAim) : 0.95);
    // a body serve goes at the man: along the line from the server to where the returner stands, so it comes into him and jams him (it
    // was aimed at the middle of the box, and went past him half a metre wide - "the computer cant hit body shots")
    if (spot === 'body') { const R = m.players[1 - i], zl = tg.z, k = (zl - p.z) / ((R.z - p.z) || 1), bx = p.x + (R.x - p.x) * k + (r.u() - 0.5) * 0.3;
      const sideX = (deuce ? -1 : 1) * p.sgn, lo = Math.min(sideX * 0.35, sideX * (COURT.halfW - 0.35)), hi = Math.max(sideX * 0.35, sideX * (COURT.halfW - 0.35)); tg.x = clamp(bx, lo, hi); }
    this.goNet = r.u() < prof.sv * (first ? 1 : (st && st.sv2k) || 0.35) || (!!p.mind && p.mind.patNow === 'sv' && (first || r.u() < 0.5));   /* (and in behind it when this point's pattern is serve and volley) */
    p.approach = this.goNet;
    return { tx: tg.x, tz: tg.z, type, spot, pace: 1 };
  }

  // ---------- rallying ----------
  rally(m, i) {
    const p = m.players[i], b = m.ball, opp = m.players[1 - i];
    if (!b.live) return;
    if (b.lastHit === i) {
      // my ball is on its way: get back to where the reply is likeliest
      this.plan = null;
      if (this.seen !== m.incoming) { this.seen = m.incoming; this.recover = this.recoverSpot(m, i); this.guess = null; this.leanX = null; }
      // coming in behind a serve or an approach: close until he is about to hit, then split step and hold
      const inc0 = m.incoming, landed = inc0 && inc0.land ? m.t > inc0.t0 + inc0.land.t - 0.08 : false;
      if ((this.goNet || p.approach) && landed) { m.splitStep(i); return; }
      // The read: as the other man shapes to hit, the computer leans toward where he has been sending the ball from that wing -
      // crosscourt, down the line - the more one-sided his habit, the likelier it guesses; the better a reader its man, the further
      // it leans. Guessed right, it is there early; guessed wrong, it is going the wrong way when the ball comes, wrong-footed.
      const md = p.mind, os = opp.stroke;
      if (md && !this.eagerPre && !this.guess && os && !os.done && os.tc != null && os.kind !== 'serve' && m.t > os.tc - 0.34) {
        const sh = md.dirOf(os.wing === 'bh' ? 'bh' : 'fh'), top = Math.max(sh[0], sh[1]), skew = top - 0.36, r = m.rng;
        this.guess = { none: true };
        // (it backs the likelier way - its habit's shares squared - and only when one way clearly leads; it leans half a metre or so)
        if (top > 0.45 && r.u() < clamp(0.25 + 1.5 * skew, 0.1, 0.8) * md.read) {
          const w0 = sh[0] * sh[0], w1 = sh[1] * sh[1], w2 = sh[2] * sh[2], u = r.u() * (w0 + w1 + w2), d = u < w0 ? 0 : u < w0 + w1 ? 1 : 2, ox = opp.x * opp.sgn, side = Math.sign(ox);
          if (d !== 2 && Math.abs(ox) > 0.8) { const lx = (d === 0 ? -side : side) * 2.7, lean = md.read * (0.35 + 0.5 * clamp(skew * 2.5, 0, 1));
            this.guess = { d, worldX: lx * opp.sgn, lean }; md.guess = { d, lx, lean, judged: false }; }
        }
      }
      if (this.recover) { let tx = this.recover.x; if (this.guess && this.guess.worldX != null) tx += clamp(this.guess.worldX - tx, -this.guess.lean, this.guess.lean); this.leanX = tx; this.goTo(p, tx, this.recover.z, 0.15); }
      return;
    }
    const inc = m.incoming; if (!inc) return;
    if (this.seen !== inc) {
      this.seen = inc; this.plan = null;
      // a swing booked for the old flight (a net cord, say) is no longer the right swing
      if (p.stroke && p.stroke.auto && !p.stroke.done) p.stroke = null;
      const serve = b.isServe;
      const sp = b.lastSpeed || 30;
      // a faster ball is read later; returners guess a little on a big first serve
      this.reactAt = m.t + p.prof.react * (p.mind ? p.mind.reactK() : 1) * (serve ? lerp(0.92, 1.22, clamp((sp - 45) / 15, 0, 1)) : 1) * (0.85 + m.rng.u() * 0.3);
      // A drop shot starts out looking like the drive it is not, and is read that much later: some at once (he half expected
      // it), some only as the ball floats over the net, the best hands hiding it longest. Read like any other ball, a drop
      // shot from the baseline came back 84% of the time; on the tour (Match Charting Project, 41,400 of them since 2015)
      // about half do, a third are winners or force the error, and the rest are the dropper's own misses.
      if (!serve && 0.12 > 0 && m.contactInfo && m.contactInfo.kind === 'drop' && m.contactInfo.who !== i) {
        const dt0 = 0.12, by = m.players[m.contactInfo.who].prof;
        this.reactAt += dt0 * (0.2 + 1.6 * m.rng.u()) * lerp(0.75, 1.25, clamp(by.touch ?? 0.5, 0, 1));
      }
      // (and now and then he is late on it - slow off the split step: more often tired or tight)
      if (!serve && p.mind && !this.eagerPre && m.rng.u() < 0.035 + 0.09 * (1 - p.mind.E) + 0.06 * p.mind.nerves) { this.reactAt += 0.09 + 0.07 * m.rng.u(); p.mind.stat.lateSplit++; }
      m.splitStep(i);
    }
    if (!this.plan) {
      if (m.t < this.reactAt) { if (this.recover && !b.isServe) this.goTo(p, this.leanX != null ? this.leanX : this.recover.x, this.recover.z, 0.2); return; }
      this.plan = this.makePlan(m, i, null);
      if (!this.plan.leave) m.burst(i, this.plan.S.x - p.x, this.plan.S.z - p.z);
    }
    const pl = this.plan;
    if (pl.leave) return;
    // the bounce is where prediction and reality part company on clay and grass
    if (!pl.rebuilt && inc.bounced && !pl.pre) this.refine(m, i, pl);
    const q = this.plan;
    this.goTo(p, q.S.x, q.S.z, 0.05);
    if (q.hit && !p.stroke && m.t >= q.tc - TIMING.prep) {
      if (!q.intent) { q.intent = this.decide(m, i, q); q.intent.state = q.state || 'neutral'; q.intent.slack = q.slack; }
      m.schedule(i, q.wing, q.intent.kind, q.tc, q.intent);
      p.stroke.bad = q.bad || 0; p.stroke.cp = q.cp;
    } else if (q.hit && p.stroke && p.stroke.auto && !p.stroke.done && !q.intent2 && m.t >= q.tc - 0.2) {
      // last look at the opponent before committing direction
      q.intent2 = true;
    }
  }

  // For a human-controlled player: where the coach would stand, with no reaction delay.
  track(m, i) {
    const inc = m.incoming, b = m.ball;
    if (!b.live || b.lastHit === i || !inc) { this.cplan = null; this.cseen = null; return null; }
    if (this.cseen !== inc) { this.cseen = inc; this.cplan = this.makePlan(m, i, null); }
    else if (this.cplan && !this.cplan.leave && !this.cplan.rebuilt && inc.bounced && !this.cplan.pre) this.refine(m, i, this.cplan);
    return this.cplan;
  }

  // After the bounce, look again: same moment, wherever the ball has actually gone.
  refine(m, i, pl) {
    const p = m.players[i], inc = m.incoming, path = inc.path, sgn = p.sgn;
    pl.rebuilt = true;
    let best = -1, bd = 1e9;
    for (let k = 0; k + 3 < path.length; k += 4) { const d = Math.abs(inc.t0 + path[k + 3] - pl.tc); if (d < bd) { bd = d; best = k; } }
    if (best < 0 || bd > 0.05) return;
    const bx = path[best], by = path[best + 1], bz = path[best + 2];
    const dev = Math.hypot(bx - pl.cp.x, by - pl.cp.y, bz - pl.cp.z);
    pl.S.x += bx - pl.cp.x; pl.S.z += bz - pl.cp.z;
    pl.cp.x = bx; pl.cp.y = by; pl.cp.z = bz;
    pl.bad = clamp((dev - 0.05) * 1.4, 0, 0.9);
    const st = p.stroke; if (st && st.auto && !st.done) st.bad = pl.bad;
  }

  // Walk the predicted path and find the best place to meet the ball.
  makePlan(m, i, keepWing) {
    const p = m.players[i], prof = p.prof, b = m.ball, inc = m.incoming, sgn = p.sgn, hs = p.hs, path = inc.path;
    // a ball that will not clear the net, or is plainly going out, is left alone
    if (inc.netY != null && !inc.bounced && inc.from !== i) {
      if (inc.netY - BALL.r < netHeightAt(0) - 0.03 && b.z * sgn < 0) return { leave: true };
    }
    const land = inc.land;
    let callOut = false;
    if (land && !inc.bounced && b.bounces === 0) {
      const side = sgn;
      const good = b.isServe ? inServiceBox(land.x, land.z, side, m.deuceSide ? side > 0 : side < 0) : inCourt(land.x, land.z, side);
      if (!good) {
        const over = b.isServe ? 0.12 : Math.max(Math.abs(land.x) - COURT.halfW, land.z * sgn - COURT.halfLen, -land.z * sgn);
        if (over > 0.10 + (1 - prof.cons) * 0.12) callOut = true;
      }
      // (and now and then the computer lets a ball go that lands a hand's breadth inside the line, sure it is out - the less steady
      // its man and the more tired, the more often: a misjudgement, the point gone)
      else if (!b.isServe && !this.eagerPre && p.mind) { const inside = Math.min(COURT.halfW - Math.abs(land.x), COURT.halfLen - land.z * sgn);
        if (inside < 0.14 && m.rng.u() < (1 - prof.cons) * 0.2 + 0.06 * (1 - p.mind.E) + 0.03) { callOut = true; this.misjudged = inc; p.mind.stat.misjudged++; p.mind.say(m, 'misjudged', 'Misjudged', 'Let it go - it was in', 3); } }
    }
    const myD = p.z * sgn, vmax = prof.speed, a = prof.accel;
    // ground covered in t seconds from a split step: a head start, then acceleration to top speed
    const v0 = Math.min(vmax, Math.hypot(p.vx, p.vz) * 0.5 + (p.burstOK ? 2.0 : 0));
    const tTop = (vmax - v0) / a, dTop = v0 * tTop + 0.5 * a * tTop * tTop;
    const cover = t => t <= 0 ? 0 : t < tTop ? v0 * t + 0.5 * a * t * t : dTop + (t - tTop) * vmax;
    // (the computer goes for any ball its arm can reach, as a person's swing does: it gave up 0.1 m short of its reach, and a serve that
    // went 2.4 m wide of it was an ace 59% of the time where his went by the person 4% of the time; the person's own legs keep the
    // old margin - their plan with this one set him off after serves he then could not reach)
    const lunge = reachFor(prof, (b.lastSpeed || 0) * 3.6, b.isServe) - REACH.ideal - (this.eagerPre ? 0.12 : 0.02);
    const landT = land ? inc.t0 + land.t : -1;
    // a person's legs (the footwork the game does for him) take a ball out of the air whenever he is inside
    // the court and it comes at a height to volley, as the first game did; the computer volleys by its plan
    const eager = !!this.eagerPre && myD < 10.8;
    const allowPre = !b.isServe && !inc.bounced && (myD < 7.2 || p.approach || this.goNet || eager);
    // how high this ball will sit up after it bounces (the top of its bounce, if it is let come to it)
    let peakB = 0; if (landT >= 0) for (let k = 0; k + 3 < path.length; k += 8) if (inc.t0 + path[k + 3] > landT && path[k + 1] > peakB) peakB = path[k + 1];
    let best = null, bestC = 1e9;
    for (let k = 0; k + 3 < path.length; k += 8) {
      const ts = inc.t0 + path[k + 3];
      if (ts < m.t + 0.07) continue;
      const bx = path[k], by = path[k + 1], bz = path[k + 2];
      const D = bz * sgn;
      if (D < 0.5) continue;
      const pre = !inc.bounced && ts < landT;
      if (pre && callOut) continue;
      if (pre) {
        // (a person's legs set him up for the overhead on a lob as deep as his baseline, and prefer it: he said "it doesnt setup
        // overheads on the lobs" - a lob landing past 10.5 m was always let bounce and played as a ball off the bounce, or volleyed
        // as a drive)
        const lobAir = !!this.eagerPre, lobbed = by > 2.0 && by < REACH.jump - 0.15 && D < (lobAir ? 12.6 : 10.5) && myD < (lobAir ? 13.5 : 11.5);
        if (!allowPre && !lobbed) continue;
        if (by < 0.45 || by > REACH.jump - 0.15) continue;
      } else {
        if (callOut) continue;
        if (by < 0.2 || by > REACH.hi - 0.1) continue;
      }
      // where to stand: the ball a comfortable arm away, a little in front
      const fhX = bx - sgn * hs * REACH.ideal, bhX = bx + sgn * hs * (REACH.ideal - 0.12);
      let wing;
      if (keepWing) wing = keepWing;
      else if (pre && by > 1.95) wing = 'fh';
      else wing = Math.abs(fhX - p.x) - prof.fhBias - (!this.eagerPre && p.mind && p.mind.patNow === 'io' ? 0.9 : 0) <= Math.abs(bhX - p.x) ? 'fh' : 'bh';   /* (running round the backhand for the inside-out forehand when that is this point's pattern) */
      const sx = pre && by > 1.95 ? bx - sgn * hs * 0.3 : wing === 'fh' ? fhX : bhX;
      const sz = bz + sgn * (pre ? 0.3 : 0.42);
      const dist = Math.hypot(sx - p.x, sz - p.z);
      const avail = ts - m.t;
      // how far short of the ideal spot he will be when the ball gets there
      const short = dist - cover(avail - (dist > 1 ? 0.08 : 0.02));
      // `slack` is spare time in seconds: positive = set and waiting, negative = arriving late
      const slack = short <= 0 ? Math.min(0.6, -short / vmax) : -short / vmax;
      // rising or falling?
      const vy = k + 9 < path.length ? (path[k + 9] - by) * 15 : -1;
      let hc;
      if (pre) hc = by > 1.95 ? Math.abs(by - 2.45) * 0.5 - (this.eagerPre && (inc.apex || 0) > 4 ? 0.6 : 0) : eager ? Math.abs(by - 1.3) * 0.4 - 0.25 + (D > 9.8 ? 0.5 : 0) : Math.abs(by - 1.15) * 0.7 + (D > 6.5 ? 0.6 : 0);
      // a person's legs set him to take the ball near the top of its bounce, where he can hit through it;
      // the computer lets it drop to the waist as its plan prefers
      // Anywhere from the knee to the shoulder a pro hits through the ball; he does not back off a high one and wait for it
      // to drop to his waist (that was the old cost, centred on 0.95 m: every high ball was let fall a metre, and nothing was
      // ever struck above 1.35 m). Inside his comfortable band a ball costs nothing for its height, and the sooner it is met
      // the better (more so the more attacking he is), so a ball that sits up is taken near the top of its bounce, early,
      // from inside the court. Above the band it costs more (a one-handed backhand's band ends lower: high to the one-hander
      // is the old weakness), and a passive player still lets a ball still rising come up to him.
      else { const one = wing === 'bh' && prof.oneHandBh, top = this.eagerPre ? 1.55 : one ? 1.22 : lerp(1.38, 1.55, prof.agg), lowB = this.eagerPre ? 0.6 : 0.55;
        // (where in the band: the top of the bounce, or as near it as his band allows: a ball that sits up above it is met
        // at the top of the band, on the way up by an attacker, on the way down by a player who lets the ball come to him)
        const want = clamp(peakB || 1, lowB + 0.3, top);
        hc = (by < lowB ? (lowB - by) * 1.6 : 0) + (by < 0.45 ? (0.45 - by) * 3 : 0) + (by > top ? (by - top) * 1.9 : 0) + Math.abs(by - want) * 0.9
           + (!this.eagerPre && vy > 0.5 ? 0.22 * (1 - prof.agg) : 0); }
      const dc = sz * sgn > 13.4 ? (sz * sgn - 13.4) * 0.6 : 0;
      let c = short <= 0.05 ? hc + dc + avail * lerp(0.08, 0.3, prof.agg) : 4 + short * 3 + hc * 0.3;
      if (c < bestC) { bestC = c; best = { tc: ts, cp: { x: bx, y: by, z: bz }, wing, S: { x: sx, z: sz }, slack, short, pre, vy, dist }; }
    }
    if (!best) return { leave: true };
    best.hit = best.short < lunge; best.lunge = lunge;
    return best;
  }

  // What to hit, from where everyone is standing. Works in "my frame": X to my right as I
  // face the net, D positive on my side — so the same code plays both ends.
  decide(m, i, pl) {
    const p = m.players[i], prof = p.prof, opp = m.players[1 - i], r = m.rng, sgn = p.sgn, b = m.ball;
    const cX = pl.cp.x * sgn, cD = pl.cp.z * sgn, h = pl.cp.y;
    const oX = opp.x * sgn, oD = opp.z * sgn;
    const HW = COURT.halfW, HL = COURT.halfLen;
    const comfort = clamp(pl.slack / 0.28, 0, 1);
    const oppAtNet = oD > -6.8, meAtNet = pl.pre || cD < 6.0;
    const cross = -(Math.sign(cX) || (r.u() < 0.5 ? 1 : -1));
    const open = Math.abs(oX) > 0.8 ? -Math.sign(oX) : cross;
    const oppBh = opp.hs;                               // X sign of the opponent's backhand wing
    // (a man whose forehand is his weapon plays it as one, whatever his aggression overall: Nadal's measured aggression is the
    // tour's lowest, 0.19, and taken for his forehand too it looped back most balls, a quarter of them two metres over the net)
    const agg = pl.wing === 'fh' && prof.fhAgg != null ? prof.fhAgg : prof.agg;
    const T = (X, D, kind, power, ang) => ({ kind, power, tx: X * sgn, tz: D * sgn, ang: !!ang });
    let goNet = this.goNet;
    const cpu = !this.eagerPre;   // (the computer; the player's own shots are chosen here too, by his game, without its reads)

    // ---- a short ball, his to finish ----
    // A ball that lands short and sits for him, at a height he can hit through, with time to set, is put away: flat and as hard as
    // he hits, into the open court near the line (now and then behind the man as he runs for it), sharply angled when he is close in,
    // and he follows it to the net. (He said "the bot rn mainly just gets points off my unforced errors instead of hitting winners or
    // capitalizing on my poor shots": nine points in ten it won were his errors; off his short or slow balls its reply was a rally
    // ball, a median 107-127 km/h - in close it took them as a net player's half-court drive at 0.6 of its pace - and a winner one
    // time in fifty to one in ten.)
    if (cpu && !pl.pre && !b.isServe && oD < -6.8 && cD < 10.4 && h > 0.62 && h < 1.75 && pl.slack > 0.06) {
      pl.state = 'attack'; this.goNet = true; p.approach = true;
      // (close in, sharply angled off; from about the service line as often as not short and wide across the court, so it bounces off
      // the side of the court out of anyone's reach - sent deep into the corner from there, two in three came back)
      const dir = r.u() < 0.82 ? open : -open, ang = cD < 7.2 || (Math.abs(cX) > 0.3 && r.u() < 0.45);
      const X = ang ? -Math.sign(cX || -dir) * (HW - r.range(0.35, 0.75)) : dir * (HW - r.range(0.45, 0.95));
      const t = T(X, ang ? -(cD < 7.2 ? r.range(4.6, 6.6) : r.range(5.4, 7.0)) : -(HL - r.range(1.0, 2.4)), h > 0.85 && !ang ? 'flat' : 'drive', 1, ang); t.kill = true; return t;
    }
    // ---- the point as his man built it (mind.js picks the pattern at the start of each point) ----
    const md = cpu ? p.mind : null, TC = TACTIC[md ? md.tactic : 'base'] || TACTIC.base, pat = md ? md.patNow : null, setOK = pl.slack > 0.02 && h > 0.4 && cD < 14;
    // the side of the other man the computer has been finding him weaker on (mind.js scouting): X sign in its own frame, and how much
    const wb = md ? md.weakBh() : 0, weakX = Math.abs(wb) > 0.25 ? (wb > 0 ? oppBh : -oppBh) : 0;
    if (md && weakX && (!md.saidT || md.saidT < m.history.length - 14)) { const c = wb > 0 ? 'bh' : 'fh', [n, e] = md.sc[c]; if (n >= 6) { md.saidT = m.history.length; md.say(m, 'scout', wb > 0 ? 'Targeting your backhand' : 'Targeting your forehand', `you have missed ${e} of ${n} there`, 2); } }
    if (pat && setOK && !pl.pre && !b.isServe && !oppAtNet && !meAtNet) {
      // serve +1: the first ball after his serve into the open court, hard
      if (pat === 'srv1' && m.score.server === i && m.rally === 2) { pl.state = 'attack'; return T(open * (HW - r.range(0.7, 1.2)), -(HL - r.range(1.2, 2.4)), r.u() < prof.flat * 1.4 ? 'flat' : 'drive', Math.min(1, 0.86 + 0.1 * agg)); }
      // the inside-out forehand from the backhand corner, into his backhand
      if (pat === 'io' && pl.wing === 'fh' && cX * p.hs < -0.15) { pl.state = 'attack'; return T(oppBh * (HW - r.range(0.9, 1.4)), -(HL - r.range(1.4, 2.5)), 'drive', Math.min(1, 0.84 + 0.12 * agg)); }
      // the drop shot once he has been pushed back
      if (pat === 'drop' && !this.noDrop && md.patStep >= 2 && oD < -(HL + 0.8) && cD < 12.6) { pl.state = 'attack'; return T(open * (HW - r.range(1.2, 1.8)), -r.range(1.5, 2.6), 'drop', 0.4); }
      // in behind a deep approach to his backhand
      if (pat === 'net' && cD < 11.3) { pl.state = 'attack'; this.goNet = true; p.approach = true; return T(oppBh * (HW - r.range(0.9, 1.5)), -(HL - r.range(1.0, 2.2)), pl.wing === 'bh' && (prof.slice || 0) > 0.05 && !this.noSlice ? 'slice' : 'drive', 0.8); }
    }

    // ---- at the net ----
    if (meAtNet) {
      pl.state = 'net';
      if (pl.pre && h > 1.95) return T(open * (HW - 1.5), -(HL - r.range(3.5, 5.5)), 'smash', 0.9);
      // (a volley above the net with time on it is punched away, angled off into the open court; a low one is played deep)
      if (cpu && pl.pre && h > 0.95 && pl.slack > 0.04) return T(open * (HW - r.range(0.55, 1.1)), -(HL - r.range(4.2, 7.2)), 'volley', 0.88);
      if (!this.noDrop && r.u() < 0.14 * prof.touch + (oD < -HL - 1 ? 0.12 : 0)) return T(open * (HW - 1.5), -r.range(1.6, 2.6), 'drop', 0.4);   // (not for a person: he plays one when he asks, ↓, "it shouldnt autodropshot")
      return T(open * (HW - r.range(1.1, 1.7)), -(HL - r.range(1.8, 4.0)), pl.pre ? 'volley' : 'drive', pl.pre ? 0.62 : 0.6);
    }
    // ---- returning serve ----
    if (b.isServe) {
      pl.state = 'return';
      const first = m.score.serveNum === 1;
      const sp = b.lastSpeed * 3.6;
      if (first && sp > 175) {
        // get it back deep through the middle or cross; chip it if stretched
        const X = r.u() < 0.55 ? r.range(-1.2, 1.2) : cross * (HW - 2.0);
        return T(X, -(HL - r.range(2.2, 3.4)), comfort < 0.25 && pl.wing === 'bh' ? 'slice' : 'drive', lerp(0.3, 0.5, prof.ret));
      }
      const dir = r.u() < 0.6 ? cross : r.u() < 0.5 ? 0 : -cross;
      return T(dir * (HW - lerp(1.9, 1.3, agg)), -(HL - r.range(1.9, 3.0)), 'drive', lerp(0.5, 0.72, prof.ret * 0.6 + agg * 0.4));
    }
    // the computer reads the court: a man pulled out wide or pushed deep is there to be beaten, and it goes for it
    // (the player's own shots come through here too, as his game chooses them, without these sharper reads)
    const oOut = Math.max(0, Math.abs(oX) - 1.3) + Math.max(0, -oD - (HL + 2.2)) * 0.6;
    let state = 'neutral';
    if (pl.slack < 0.03 || cD > 14.4 || h < 0.36) state = 'defend';
    else if (comfort > (cpu ? 0.32 : AIT.atkComfort) && (cD < AIT.atkDepth || (cpu && oOut > 0.7 && cD < 13.2) || (h > 0.8 && h < 1.7 && cD < 12.8 && r.u() < (h > 1.2 && cD < 12.2 ? 0.25 : 0) + (cpu ? 0.62 : AIT.atkRoll) + agg * 0.45 + Math.max(0, m.rally - 5) * 0.045))) state = 'attack';
    pl.state = state;

    // ---- he is at the net: pass or lob ----
    if (oppAtNet) {
      pl.state = 'pass';
      // (as often as he lobs: Laver, McEnroe and Connors three or four times as often as Sinner)
      const lobP = Math.min(0.8, (state === 'defend' ? 0.5 : (oD > -4.2 ? 0.22 : 0.10)) * clamp(((prof.style && prof.style.lob) || 1.2) / 1.2, 0.45, 2.4));
      // (not for a person: he lobs when he asks, ↑ held, and said "get rid of autolob"; the game's choice for him is a pass)
      if (!this.noLob && r.u() < lobP) return T(cross * r.range(1.0, 2.6), -(HL - r.range(1.2, 2.2)), 'lob', state === 'defend' ? 0.7 : 0.45);
      const dir = r.u() < 0.56 ? open : -open;
      return T(dir * (HW - r.range(0.75, 1.2)), -(HL - r.range(2.6, 5.8)), 'drive', state === 'defend' ? 0.5 : 0.82);
    }
    if (state === 'defend') {
      if (md && r.u() < 0.03 + 0.05 * md.nerves + 0.03 * agg) { md.stat.badChoice = (md.stat.badChoice || 0) + 1; return T(open * (HW - 0.5), -(HL - 1.0), 'flat', 1); }
      const X = r.u() < 0.65 ? cross * (HW - r.range(1.9, 2.6)) : r.range(-1, 1);
      if (pl.wing === 'bh' && r.u() < 0.35 + prof.slice * 1.6) return T(X, -(HL - r.range(2.2, 3.2)), 'slice', 0.45);
      return T(X, -(HL - r.range(2.0, 3.0)), 'loop', 0.4);
    }
    if (state === 'attack') {
      // the drop shot, when he is camped behind the baseline
      if (!this.noDrop && oD < -(HL + 0.9) && cD < 11.6 && r.u() < prof.drop * (cpu ? 6.5 : 3.2) + (cpu && oD < -(HL + 2.2) ? 0.08 : 0))
        return T(open * (HW - r.range(1.2, 1.8)), -r.range(1.5, 2.7), 'drop', 0.4);
      // the short angle crosscourt, from inside the court: it lands near the side line in front of the service line and
      // goes off the court, dragging him with it
      // (his own game's choice too, now: it never chose one for him, and he said "balls never go anything but deep")
      if (cD < 11.4 && Math.abs(cX) > 0.6 && r.u() < 0.18 + agg * 0.2)
        return T(-Math.sign(cX) * (HW - r.range(0.45, 0.8)), -r.range(4.6, 6.2), 'drive', 0.62, true);
      // into the open court, almost always when he is out of position
      const dir = r.u() < (cpu ? 0.72 + Math.min(0.24, oOut * 0.2) : 0.72) ? open : -open;
      const short = cD < 8.8;
      if (!goNet && cD < 10.2 && r.u() < prof.net * (cpu ? 3.2 : 2.0) * TC.net + (cD < 7.5 ? 0.45 : 0) + (cpu && short ? 0.2 : 0)) goNet = true;
      this.goNet = goNet; p.approach = goNet;
      const mX = (lerp(AIT.atkX0, AIT.atkX1, agg) * (cpu ? 0.82 : 1) + r.range(-0.1, 0.2)) * TC.margin, mD = short ? r.range(2.4, 4.6) : (lerp(AIT.atkD0, AIT.atkD1, agg) + r.range(-0.2, 0.4)) * TC.margin;
      const kind = goNet && pl.wing === 'bh' && !this.noSlice && r.u() < prof.slice * 2 ? 'slice' : r.u() < prof.flat * (cpu ? 1.4 : 1) ? 'flat' : 'drive';
      const dirW = weakX && r.u() < 0.4 * Math.abs(wb) ? weakX : dir;
      return T(dirW * (HW - mX), -(HL - mD), kind, Math.min(1, lerp(AIT.atkP0, AIT.atkP1, agg) + (cpu ? 0.06 : 0) + TC.push));
    }
    // ---- neutral: build the point ----
    const dirs = prof.style ? (pl.wing === 'fh' ? prof.style.fh : prof.style.bh) : [0.6, 0.2];
    // the short angle: crosscourt, landing near the side line about the service line, so that it runs on off the court and takes
    // him with it - off a ball he is set for, most often from out wide (an angle answers an angle) and by the heavy topspin
    // forehands, Nadal's and Alcaraz's; some in every man's rallies (he said "balls never go anything but deep. like there are no
    // short + wide shots": they were 4% of rally balls, all of them a deep ball gone astray)
    { const wideK = clamp((Math.abs(cX) - 1.0) / 2.4, 0, 1), spinK = pl.wing === 'fh' ? clamp(((prof.fhRpm || 2600) - 2400) / 1400, 0, 1) : 0.3 * clamp(((prof.bhRpm || 1800) - 1600) / 1000, 0, 1);
      const pA = (0.05 + 0.13 * wideK + 0.07 * spinK + 0.04 * agg) * (cD < 13.2 ? 1 : 0.3) * (h < 1.6 ? 1 : 0.4);
      if (Math.abs(cX) > 0.4 && pl.slack > 0.04 && r.u() < pA) return T(-Math.sign(cX) * (HW - r.range(0.4, 0.95)), -r.range(4.3, 6.4), 'drive', 0.58, true); }
    const u = r.u();
    let X;
    // building the point: a man out of position is moved again, into the space he has left
    if (cpu && oOut > 0.4 && r.u() < 0.7) X = open * (HW - (lerp(AIT.neuX0, AIT.neuX1, agg) * 0.85 + r.range(-0.1, 0.3)));
    // (crosscourt, through the middle or down the line as often as he does on that wing: Hewitt's backhand crosscourt 68% of the
    // time, Nadal's forehand 68% with the inside-out, Wawrinka's backhand down the line one in five)
    else if (u < dirs[0]) X = cross * (HW - (lerp(AIT.neuX0, AIT.neuX1, agg) + r.range(-0.15, 0.4)));
    else if (u < 1 - dirs[1]) X = r.u() < 0.6 ? oppBh * r.range(0.3, 1.6) : r.range(-1.2, 1.2);
    else X = -cross * (HW - (lerp(AIT.neuX0, AIT.neuX1, agg) + r.range(0, 0.4)));
    let D = -(HL - (lerp(AIT.neuD0, AIT.neuD1, agg) + r.range(-0.4, 0.7)) * TC.margin);
    if (TC.margin !== 1) X = Math.sign(X || 1) * Math.max(0.3, HW - (HW - Math.abs(X)) * TC.margin);
    if (md) {
      // the backhand crosscourt, until a ball lands short enough to go down the line
      if (pat === 'bhx' && pl.wing === 'bh') { if (cD < 10.6 && pl.slack > 0.08) { pl.state = 'attack'; return T(-cross * (HW - r.range(0.9, 1.3)), -(HL - r.range(1.4, 2.4)), 'drive', 0.86); } X = cross * (HW - r.range(1.3, 1.9)); }
      // heavy topspin crosscourt into his backhand, over and over
      else if (pat === 'heavy' && pl.wing === 'fh') { X = oppBh * (HW - r.range(1.3, 1.9)); D = -(HL - r.range(1.6, 2.6)); return T(X, D, 'drive', 0.55); }
      // where scouting has found him weak: his weaker wing; high balls if he misses those; moved about if he misses on the run
      else if (weakX && r.u() < 0.55 * Math.abs(wb)) { X = weakX * (HW - r.range(1.2, 1.8) * TC.margin); md.stat.targeted = (md.stat.targeted || 0) + 1; }
      if (md.weakHigh() > 0.3 && h < 1.4 && r.u() < 0.3 * md.weakHigh()) { md.stat.highBall = (md.stat.highBall || 0) + 1;
        if (!md.saidH || md.saidH < m.history.length - 16) { md.saidH = m.history.length; md.say(m, 'scout', 'High to you', 'you miss more of the high ones', 1); }
        return T(X, -(HL - r.range(1.6, 2.6)), 'loop', 0.62); }
      if (md.weakRun() > 0.3 && r.u() < 0.35 * md.weakRun()) X = open * (HW - r.range(0.9, 1.3));
    }
    // (not for a person in a rally or an approach: his backhand is a drive, struck as hard as he times it - sliced for him at the
    // game's choice it came off at 87 km/h, "Perfect"; defending at full stretch and returning a big serve it still may be)
    if (pl.wing === 'bh' && !this.noSlice && r.u() < prof.slice) return T(X * 0.9, D, 'slice', 0.55);
    // a ball sitting up at the shoulders: an aggressive player, set in time, takes it on and drives it; others loop it back
    if (h > 1.5) { if (h < 1.85 && pl.slack > 0.08 && r.u() < agg * 0.9) return T(X * 1.05, D, 'drive', lerp(0.72, 0.9, agg)); return T(X, D, 'loop', 0.6); }
    return T(X, D, 'drive', lerp(AIT.neuP0, AIT.neuP1, agg) + r.range(-0.05, 0.08) + TC.push);
  }

  recoverSpot(m, i) {
    const p = m.players[i], prof = p.prof, sgn = p.sgn, inc = m.incoming, surf = m.env.surf.key;
    const Xl = inc && inc.land ? inc.land.x * sgn : 0, Dl = inc && inc.land ? inc.land.z * sgn : -9;
    if (this.goNet || p.approach) {
      p.atNet = true;
      // close behind the ball and shade toward the line it can be passed down
      return { x: clamp(Xl * 0.42, -2.4, 2.4) * sgn, z: sgn * lerp(4.6, 3.0, clamp((p.z * sgn < 7 ? 1 : 0), 0, 1)) };
    }
    // (where he rallies from, data.js STYLE: Agassi on the baseline, Nadal two metres back and more on clay, Monfils near the wall)
    // (at about half his distance from a metre and a bit back: right on the baseline the game's Agassi had too little time, and the
    // man playing him won 6% more of the points)
    const base = prof.style ? COURT.halfLen + clamp(1.2 + (prof.style.rd - 1.2) * 0.5 + (surf === 'clay' ? 0.6 : surf === 'grass' ? -0.3 : 0), 0.3, 3.4)
      : COURT.halfLen + (surf === 'clay' ? 1.7 : surf === 'grass' ? 0.8 : 1.15) - prof.agg * 0.5;
    // a drop shot of mine pulls him in, so I step up too
    const up = Dl > -4 ? 1.2 : 0;
    return { x: clamp(-0.18 * Xl, -1.2, 1.2) * sgn, z: sgn * (base - up) };
  }
}
