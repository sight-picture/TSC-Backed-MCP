/** Maximal cyclic components of a closed adjacency map. Every target is also a vertex. */
export function importCycles(graph: ReadonlyMap<string, ReadonlySet<string>>): string[][] {
  const reverse = new Map<string, string[]>();
  for (const vertex of graph.keys()) reverse.set(vertex, []);
  for (const [source, targets] of graph) {
    for (const target of targets) reverse.get(target)!.push(source);
  }

  // Finish each vertex only after exploring all its successors. Explicit frames keep long
  // import chains off the call stack and avoid rescanning a vertex's outgoing edges.
  const seen = new Set<string>();
  const finished: string[] = [];
  const stack: { vertex: string; edges: Iterator<string> }[] = [];
  const visit = (vertex: string) => {
    seen.add(vertex);
    stack.push({ vertex, edges: graph.get(vertex)!.values() });
  };
  for (const start of graph.keys()) {
    if (seen.has(start)) continue;
    visit(start);
    while (stack.length) {
      const frame = stack[stack.length - 1]!;
      const next = frame.edges.next();
      if (next.done) {
        finished.push(frame.vertex);
        stack.pop();
      } else if (!seen.has(next.value)) {
        visit(next.value);
      }
    }
  }

  // In decreasing finish order, each reverse traversal reaches exactly one remaining SCC.
  seen.clear();
  const cycles: string[][] = [];
  while (finished.length) {
    const start = finished.pop()!;
    if (seen.has(start)) continue;
    const component = [start];
    seen.add(start);
    for (let i = 0; i < component.length; i++) {
      for (const predecessor of reverse.get(component[i]!)!) {
        if (seen.has(predecessor)) continue;
        seen.add(predecessor);
        component.push(predecessor);
      }
    }
    if (component.length > 1 || graph.get(start)!.has(start)) cycles.push(component);
  }
  return cycles;
}
