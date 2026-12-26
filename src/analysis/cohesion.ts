export function cohesion(methods: readonly ReadonlySet<number>[]) {
  const previous = new Map<number, number[]>();
  let numerator = 0;
  for (const [index, fields] of methods.entries()) {
    const matched = new Set<number>();
    for (const field of fields) {
      const users = previous.get(field);
      if (users) {
        for (const earlier of users) matched.add(earlier);
        users.push(index);
      } else {
        previous.set(field, [index]);
      }
    }
    numerator += matched.size;
  }
  const denominator = methods.length * (methods.length - 1) / 2;
  return { numerator, denominator, score: denominator ? numerator / denominator : null };
}
