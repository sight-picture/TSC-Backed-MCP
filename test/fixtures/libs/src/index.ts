export const trimmed = '  x  '.trim();
export class AppError extends Error {}
export function shout(): string {
  return trimmed.toUpperCase();
}
export const failure = new RangeError('x');
