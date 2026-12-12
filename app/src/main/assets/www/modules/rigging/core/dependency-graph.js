/**
 * Small deterministic dependency graph for procedural rig evaluation.
 * Nodes evaluate after their dependencies and are cached until marked dirty.
 */
export class DependencyCycleError extends Error {
  constructor(path) {
    super('Dependency cycle detected: ' + path.join(' -> '));
    this.name = 'DependencyCycleError';
    this.path = path;
  }
}

export class DependencyGraph {
  constructor() {
    this.nodes = new Map();
    this.cache = new Map();
    this.dirty = new Set();
  }

  add(id, dependencies, evaluate) {
    if (!id || typeof evaluate !== 'function') throw new TypeError('A node needs an id and evaluator');
    this.nodes.set(id, { id, dependencies: [...new Set(dependencies || [])], evaluate });
    this.markDirty(id);
    return id;
  }

  remove(id) {
    this.nodes.delete(id);
    this.cache.delete(id);
    this.dirty.delete(id);
    for (const node of this.nodes.values()) if (node.dependencies.includes(id)) this.markDirty(node.id);
  }

  markDirty(id) {
    if (!this.nodes.has(id)) return;
    const queue = [id];
    while (queue.length) {
      const current = queue.shift();
      if (this.dirty.has(current)) continue;
      this.dirty.add(current);
      for (const node of this.nodes.values()) if (node.dependencies.includes(current)) queue.push(node.id);
    }
  }

  markAllDirty() {
    for (const id of this.nodes.keys()) this.dirty.add(id);
  }

  order() {
    const order = [], state = new Map(), stack = [];
    const visit = id => {
      const status = state.get(id) || 0;
      if (status === 2) return;
      if (status === 1) {
        const start = stack.indexOf(id);
        throw new DependencyCycleError([...stack.slice(start), id]);
      }
      const node = this.nodes.get(id);
      if (!node) throw new Error('Missing dependency node: ' + id);
      state.set(id, 1); stack.push(id);
      for (const dep of node.dependencies) {
        if (!this.nodes.has(dep)) throw new Error('Node ' + id + ' depends on missing node ' + dep);
        visit(dep);
      }
      stack.pop(); state.set(id, 2); order.push(id);
    };
    for (const id of this.nodes.keys()) visit(id);
    return order;
  }

  evaluate(context = {}) {
    const values = new Map();
    for (const id of this.order()) {
      if (!this.dirty.has(id) && this.cache.has(id)) {
        values.set(id, this.cache.get(id));
        continue;
      }
      const node = this.nodes.get(id);
      const dependencies = Object.fromEntries(node.dependencies.map(dep => [dep, values.get(dep)]));
      const value = node.evaluate({ context, dependencies, get: key => values.get(key) });
      values.set(id, value);
      this.cache.set(id, value);
    }
    this.dirty.clear();
    return values;
  }
}
