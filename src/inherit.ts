export function inherited<Node, Value>(
  node: Node,
  valueOf: (node: Node) => Value | undefined,
  parentsOf: (node: Node) => Node[],
  seen: Set<Node> = new Set(),
): Value | undefined {
  if (seen.has(node)) return undefined;
  seen.add(node);
  const own = valueOf(node);
  if (own !== undefined) return own;
  for (const parent of parentsOf(node)) {
    const value = inherited(parent, valueOf, parentsOf, seen);
    if (value !== undefined) return value;
  }
  return undefined;
}
