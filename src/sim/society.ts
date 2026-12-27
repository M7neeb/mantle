import type { Body } from './body';
import { clamp } from './vec';

/** What the maps of a world add up to: shares of the whole globe, 0 to 1. */
export interface Cover { city: number; forest: number; ice: number; plague: number; molten: number }

/** People in billions follow the cities; know-how grows while there are enough of them. */
export function live(b: Body, cover: Cover, dt: number, counted?: number): void {
  const want = counted ?? cover.city * 95;
  b.people = counted !== undefined ? counted : want < 0.0005 ? 0 : b.people + (want - b.people) * clamp(dt * 1.5);
  if (b.people > 0.05) b.tech = clamp(b.tech + dt * 0.004 * Math.sqrt(b.people));
  else b.tech = Math.max(0, b.tech - dt * 0.02);
}

/** Rockets per second. */
export const launchRate = (b: Body) => (b.tech < 0.35 || b.people < 0.3 ? 0 : 0.05 * b.tech * Math.min(3, b.people / 3));
/** How many incoming rocks a world can shoot at in a second. */
export const defence = (b: Body) => (b.tech < 0.55 || b.people < 0.5 ? 0 : (b.tech - 0.45) * Math.min(1.6, b.people / 4));

export function peopleText(bn: number): string {
  if (bn <= 0) return 'Nobody';
  if (bn < 0.001) return `${Math.max(1, Math.round(bn * 1e6))} thousand`;
  if (bn < 1) return `${Math.round(bn * 1000)} million`;
  return `${bn.toFixed(1)} billion`;
}
