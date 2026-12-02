// A bare address is local; remote addresses (including parent) are machine/tN.
export function activity(agents, terminals, machines, panes) {
  const ready = new Set(machines.filter(m => m.layout === 'ready').map(m => m.name));
  function available(address) {
    const slash = address.indexOf('/');
    return ready.has(slash < 0 ? null : address.slice(0, slash));
  }
  const visited = new Set();
  let unknown = false;
  for (const a of agents) {
    if (!available(a.address)) { unknown = true; continue; }
    if (a.status === 'working') return 'moving';
    if (a.status == null) unknown = true;
    visited.add(a.address);
  }
  if (visited.size) {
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
        if (t.status === 'working') return 'moving';
        if (t.status == null) unknown = true;
        visited.add(t.address);
      }
    }
  }
  return unknown ? 'unknown' : 'resting';
}
