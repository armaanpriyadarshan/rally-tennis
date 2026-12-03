// Footwork lab frames: dev.html?fw=<clip>|mm[&path=wide|shuffle|short|back], N moments across the clip or path, each shot from
// VIEW (tv: high behind, as the broadcast; back; side; front). env: OUT (file prefix), N (frames, 12), VIEW (tv), T0/T1 (span, s)
export default async function ({ ev, shot }) {
  const E = process.env, OUT = E.OUT || '/tmp/fw', N = +(E.N || 12), VW = E.VIEW || 'tv';
  for (let i = 0; i < 40 && !(await ev('!!window.__fw')); i++) await new Promise(r => setTimeout(r, 250));
  const dur = await ev('__fw.dur()'), t0 = +(E.T0 || 0), t1 = Math.min(+(E.T1 || dur), dur);
  for (let k = 0; k < N; k++) { const t = t0 + (t1 - t0) * k / Math.max(1, N - 1); const info = await ev(`__fw.go(${t}, ${JSON.stringify(VW)})`); await shot(`${OUT}_${String(k).padStart(2, '0')}.jpg`); console.log(k, t.toFixed(2), info); }
}
