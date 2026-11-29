// All times are seconds. A fresh reload is not a resumed animation stage.
export function reloadSeconds(p, missing = p.magazine) {
  if (!Number.isInteger(missing) || missing < 0 || missing > p.magazine) return null;
  if (!missing) return 0;
  const m = p.reloadModel;
  if (!m) return null;
  if (m.style !== 'loop') return p.reloadCycleSeconds ?? null;
  if (!(m.rounds > 0) || ![m.entry,m.loop,m.exit].every(Number.isFinite)) return null;
  return m.entry + Math.ceil(missing / m.rounds) * m.loop + m.exit;
}

export function reloadBasis(p) {
  const m = p.reloadModel;
  return m?.style === 'loop'
    ? `Estimate: ${+m.entry.toFixed(3)} s entry + ${m.loop} s per ${m.rounds}-round batch + ${+m.exit.toFixed(3)} s exit. No rounds credited on entry or exit.`
    : 'Estimate: one uninterrupted magazine action at the modified reload stat. Animation stages are checkpoints, not seconds to add.';
}

// First discharge to first discharge of the next magazine. Gates can expire
// during a reload. Only the next trigger's preparation follows that boundary.
export function firingSequence(p, automatic = false) {
  const s = p.sequence;
  const missing = why => ({cycle: null, firingRate: null, reason: why});
  if (!s || !(p.rpm > 0)) return missing('Final firing rate is unresolved (modifier order).');
  const mag = p.magazine, interval = 60 / p.rpm;
  const burst = ['burst','charged burst'].includes(s.kind);
  const size = burst ? p.burstSize : 1;
  if (!Number.isInteger(mag) || mag < 1 || !Number.isInteger(size) || size < 1) return missing('Magazine or burst size unavailable.');
  if ((burst || s.mode === 'boltaction') && !(p.cooldown >= 0 && Number.isFinite(p.cooldown))) return missing('Action cooldown unavailable.');
  const gate = s.mode === 'boltaction' ? p.cooldown : burst ? Math.max(interval, p.cooldown) :
    s.kind === 'double action' ? Math.max(interval, s.settleADS) : interval;
  const preparation = n => s.kind === 'charged burst' ? s.startup + Math.max(0,n-s.minBurst)*s.extraCharge :
    s.kind === 'railgun' ? s.startup : s.kind === 'double action' ? s.triggerADS : 0;
  const firstGroup = Math.min(size, mag);
  const loadedPeriod = (firstGroup-1)*interval + gate + preparation(firstGroup);
  let lastShot = 0;
  for (let fired = 0; fired < mag;) {
    const n = Math.min(size, mag-fired);
    if (fired) lastShot += gate + preparation(n);
    lastShot += (n-1)*interval;
    fired += n;
  }
  const reload = reloadSeconds(p), wait = automatic ? p.autoReloadDelay : 0;
  const restart = preparation(firstGroup) + (s.kind === 'beam' ? s.startup : 0);
  const cycle = Number.isFinite(reload) && Number.isFinite(wait) ? lastShot + Math.max(gate, reload + wait) + restart : null;
  return {lastShot, cycle, firingRate: mag > 1 && loadedPeriod > 0 ? firstGroup / loadedPeriod : null,
    reason: mag === 1 ? 'One round: no repeatable loaded-magazine firing rate. Sustained DPS includes reloading.' :
      burst ? 'Burst estimate: RPM within the burst, cooldown from its last round; charge per trigger when applicable.' :
      s.kind === 'railgun' ? 'ADS estimate: charge each shot after the selected fire-action gate.' :
      s.kind === 'beam' ? 'Held beam: charge once after reloading, not per round.' :
      s.kind === 'double action' ? 'ADS estimate: trigger delay after the longer of settling and the RPM gate.' :
      s.kind === 'bolt' ? 'Bolt cooldown selects the firing gate instead of RPM.' : 'Ready weapon: one discharge per RPM interval.'};
}
