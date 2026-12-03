// Footwork in a computer match, from the game's own TV camera: start a demo, run to SKIP seconds of live play, then N frames every
// STEP game frames; each shot's file gets the near player's place on the screen in the log (x y in pixels), to crop around him.
// env: P0 P1 VEN RSEED SKIP N STEP OUT
export default async function ({ ev, shot }) {
  const E = process.env, OUT = E.OUT || '/tmp/fwg', N = +(E.N || 24), STEP = +(E.STEP || 2), SKIP = +(E.SKIP || 4);
  console.log(await ev(`(async () => {
    const A = window.__app, D = await import('./js/data.js');
    const T = D.TOURNAMENTS.find(t => t.key === ${JSON.stringify(E.VEN || '')}) || D.TOURNAMENTS.find(t => !t.indoor && t.surface === 'hard') || D.TOURNAMENTS[0];
    const ix = n => D.PLAYERS.findIndex(p => (p.facts && p.facts.name || '').includes(n));
    { let rs = ${+(E.RSEED || 7)}; Math.random = () => (rs = (rs * 48271) % 2147483647) / 2147483647; }
    A.mode = 'match'; A.covered = false; document.querySelectorAll('#hud,#overlay,#ui,#shade,#bug,#strap,#tip,#cut,#wipe').forEach(e => e.style.display = 'none');
    await A.game.start({ T, weather: 'clear', p0: ix(${JSON.stringify(E.P0 || 'Sinner')}), p1: ix(${JSON.stringify(E.P1 || 'Alcaraz')}), demo: true, cam: 'tv', pace: 1, format: 'atp3', seed: ${+(E.RSEED || 7)} });
    A.game.running = false; window.__g = A.game; return 'started'; })()`));
  console.log(await ev(`(() => { const g = window.__g; let live = 0; for (let f = 0; f < 60 * 120 && live < ${SKIP} * 60; f++) { g.running = true; g.frame(1 / 60); g.running = false; if (g.match.phase === 'live') live++; } return 'at ' + g.match.t.toFixed(2) + ' ' + g.match.phase; })()`));
  for (let k = 0; k < N; k++) {
    const r = await ev(`(() => { const g = window.__g, m = g.match; for (let f = 0; f < ${STEP}; f++) { g.running = true; g.frame(1 / 60); g.running = false; }
      const p = m.players[0], fg = g.fig[0], c = g.gfx.camera, V = c.position.clone().set(p.x, 0.9, p.z).project(c), W = innerWidth, H = innerHeight;
      return [Math.round((V.x + 1) / 2 * W), Math.round((1 - V.y) / 2 * H), m.phase, Math.hypot(p.vx, p.vz).toFixed(2), (fg.fwW || 0).toFixed(2), fg.fw && fg.fw.last ? fg.fw.last.id + '@' + fg.fw.last.f : '-'].join(' '); })()`);
    await shot(`${OUT}_${String(k).padStart(2, '0')}.jpg`); console.log(k, r);
  }
}
