// Which object a finger means: the whole model first, then one level deeper each time it is picked again.
import { parentOf } from '../hierarchy.js';

export function chainOf(o, objects) {
  const chain = [o];
  for (let p = parentOf(o, objects); p; p = parentOf(p, objects)) chain.push(p);
  return chain;   // part first, top-level model last
}

export function pickTarget(hit, selected, objects) {
  const chain = chainOf(hit, objects);
  if (!selected) return chain[chain.length - 1];
  const at = chain.indexOf(selected);
  if (at >= 0) return chain[Math.max(0, at - 1)];
  // Something else in the same model: stay at the level the person is working on.
  for (const above of chainOf(selected, objects).slice(1)) {
    const i = chain.indexOf(above);
    if (i > 0) return chain[i - 1];
  }
  return chain[chain.length - 1];
}
