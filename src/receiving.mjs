export function receive(windows, destination, count, spec, tick) {
  if (count > 1) return 'collision';
  if (tick > spec.due) return 'late';
  const phases = windows[destination];
  if (!phases) return 'active';
  if (destination !== spec.gate) return 'wrong gate';
  return phases.includes(tick % 3) ? 'delivered' : 'closed gate';
}
