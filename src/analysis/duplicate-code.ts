import { capList, MAX_CAP } from '../core/caps.js';

export type TokenStream = { ids: number[]; selected: boolean; inRoot: boolean };
type Interval = { start: number; end: number; tokenCount: number; inRoot: boolean };

// Ranks start at 1. Rank 0 sorts a missing second half before any actual suffix.
function suffixArray(symbols: number[]) {
  const size = symbols.length;
  let ranks = symbols;
  const order = symbols.map((_, index) => index);
  const buffer = new Array<number>(size);
  const counts = new Array<number>(size + 1);
  function sortBy(offset: number, from: number[], to: number[]) {
    counts.fill(0);
    for (const index of from) {
      const rank = ranks[index + offset] ?? 0;
      counts[rank] = counts[rank]! + 1;
    }
    let next = 0;
    for (let rank = 0; rank <= size; rank++) {
      const count = counts[rank]!;
      counts[rank] = next;
      next += count;
    }
    for (const index of from) {
      const rank = ranks[index + offset] ?? 0;
      const position = counts[rank]!;
      to[position] = index;
      counts[rank] = position + 1;
    }
  }

  for (let width = 1; width < size; width *= 2) {
    sortBy(width, order, buffer);
    sortBy(0, buffer, order);
    const nextRanks = new Array<number>(size);
    let rank = 0;
    for (let i = 0; i < size; i++) {
      const index = order[i]!;
      const previous = order[i - 1]!;
      if (!i || ranks[index] !== ranks[previous] || ranks[index + width] !== ranks[previous + width]) rank++;
      nextRanks[index] = rank;
    }
    if (rank === size) break;
    ranks = nextRanks;
  }
  return order;
}

// Kasai: shifting both starts one token right preserves all but the first shared token.
function sharedPrefixes(symbols: number[], order: number[]) {
  const positions = new Array<number>(order.length);
  for (const [index, start] of order.entries()) positions[start] = index;
  const lengths = new Array<number>(order.length).fill(0);
  let shared = 0;
  for (let start = 0; start < symbols.length; start++) {
    const index = positions[start];
    if (!index) {
      shared = 0;
      continue;
    }
    const other = order[index - 1]!;
    while (symbols[start + shared] === symbols[other + shared]) shared++;
    lengths[index] = shared;
    if (shared) shared--;
  }
  return lengths;
}

export function duplicateCode(streams: TokenStream[], minTokens: number, cap: number) {
  // Each unique separator prevents a match crossing a file boundary. It also supplies
  // a distinct predecessor for the next file. The very first file has predecessor 0.
  const symbols: number[] = [];
  const files: number[] = [];
  const offsets: number[] = [];
  const ranks = new Map<number, number>();
  for (const [file, stream] of streams.entries()) {
    offsets.push(symbols.length);
    for (const id of stream.ids) {
      if (!ranks.has(id)) ranks.set(id, streams.length + ranks.size + 1);
      symbols.push(ranks.get(id)!);
      files.push(file);
    }
    symbols.push(file + 1);
    files.push(file);
  }
  const order = suffixArray(symbols);
  const lengths = sharedPrefixes(symbols, order);
  const changes = [0];
  const inside = [0];
  const nextSelected = new Array<number>(order.length + 1);
  nextSelected[order.length] = order.length;
  for (let i = order.length - 1; i >= 0; i--) {
    nextSelected[i] = streams[files[order[i]!]!]!.selected ? i : nextSelected[i + 1]!;
  }
  for (const [i, start] of order.entries()) {
    const changed = i > 0 && symbols[start - 1] !== symbols[order[i - 1]! - 1];
    changes.push(changes[i]! + Number(changed));
    inside.push(inside[i]! + Number(streams[files[start]!]!.inRoot));
  }

  // An LCP plateau and its deeper children cover the complete set of starts.
  // Popping on a strict decrease yields one right-maximal interval per depth.
  const stack: { start: number; tokenCount: number }[] = [];
  const groups: Interval[] = [];
  for (let end = 1; end <= order.length; end++) {
    const depth = lengths[end] ?? 0;
    let start = end - 1;
    while (stack.length && stack.at(-1)!.tokenCount > depth) {
      const interval = stack.pop()!;
      start = interval.start;
      // A common predecessor would extend every occurrence left.
      if (changes[end]! > changes[start + 1]! && nextSelected[start]! < end) {
        groups.push({ ...interval, end, inRoot: inside[end]! > inside[start]! });
      }
    }
    if (depth >= minTokens && (!stack.length || stack.at(-1)!.tokenCount < depth)) {
      stack.push({ start, tokenCount: depth });
    }
  }
  groups.sort((a, b) => Number(b.inRoot) - Number(a.inRoot) || b.tokenCount - a.tokenCount || a.start - b.start);
  const limited = capList(groups, cap);
  let remaining = MAX_CAP;
  const items = limited.items.map(({ start, end, tokenCount }) => {
    const selected = nextSelected[start]!;
    const occurrenceCount = end - start;
    const count = Math.min(occurrenceCount, 2 + remaining);
    remaining -= count - 2;
    const starts = [order[selected]!];
    for (let i = start; starts.length < count; i++) {
      if (i !== selected) starts.push(order[i]!);
    }
    const omittedOccurrences = occurrenceCount - count;
    if (omittedOccurrences) limited.truncated = true;
    const occurrences = starts.sort((a, b) => a - b).map((index) => {
      const file = files[index]!;
      return { file, token: index - offsets[file]! };
    });
    return { tokenCount, occurrenceCount, omittedOccurrences, occurrences };
  });
  return { ...limited, items };
}
