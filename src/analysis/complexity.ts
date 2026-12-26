export function branchCounts() {
  return { if: 0, loop: 0, case: 0, catch: 0, ternary: 0, and: 0, or: 0, nullish: 0 };
}

export type BranchCounts = ReturnType<typeof branchCounts>;
export type Decision = keyof BranchCounts;

export function countDecision(branches: BranchCounts, decision: Decision): void {
  branches[decision]++;
}

export function complexityScore(branches: BranchCounts): number {
  return Object.values(branches).reduce((score, count) => score + count, 1);
}
