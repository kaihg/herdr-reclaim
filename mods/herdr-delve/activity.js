// A bare address is local; remote addresses (including parent) are machine/tN.
export function activity(agents, terminals, machines, panes, previousWorkers) {
  const ready = new Set(machines.filter(m => m.layout === 'ready').map(m => m.name));
  function available(address) {
    const slash = address.indexOf('/');
    return ready.has(slash < 0 ? null : address.slice(0, slash));
  }
  const visited = new Set();
  let unknown = false, workers = null, ended = 0, latest = 0;
  function observe(address, status, since) {
    if (status === 'working') (workers ??= new Set()).add(address);
    else if (status == null) unknown = true;
    else if (previousWorkers?.has(address) && Number.isFinite(since)) {
      ended++;
      latest = Math.max(latest, since);
    }
  }
  for (const a of agents) {
    if (!available(a.address)) { unknown = true; continue; }
    if (visited.has(a.address)) continue;
    observe(a.address, a.status, a.since);
    visited.add(a.address);
  }
  if (visited.size && terminals.length) {
    const visible = new Set(panes.map(p => p.terminal));
    const children = new Map();
    for (const t of terminals) {
      if (!t.parent || t.state !== 'live' || visible.has(t.address) || !available(t.address)) continue;
      if (!children.has(t.parent)) children.set(t.parent, []);
      children.get(t.parent).push(t);
    }
    // Set iteration also visits newly added descendants; cycles terminate.
    for (const address of visited) {
      const nodes = children.get(address);
      if (!nodes) continue;
      for (const t of nodes) {
        if (visited.has(t.address)) continue;
        observe(t.address, t.status, t.status_ms);
        visited.add(t.address);
      }
    }
  }
  // Only backdate the transition when every previously working participant
  // reported its stop. A missing terminal or an old core has no such clock.
  return { state: workers ? 'moving' : unknown ? 'unknown' : 'resting', workers,
    stoppedAt: ended && ended === previousWorkers?.size ? latest : null };
}
