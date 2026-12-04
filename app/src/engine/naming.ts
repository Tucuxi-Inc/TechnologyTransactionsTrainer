// When a point's habit may be named (the session's naming guard). One rule for every view that could name or mark it: the session's
// margin and read cards (ui/session/read/view.ts) and the live view of the map in all its forms (ui/map/live.ts, LiveView.tsx).
// A leaf: it imports only a type, so the map's code can use it without the engine.
import type { PointState } from '@/engine/session';

/**
 * True once the point's habit may be named: the point is closed, or an answer on it has been read. Naming it before the learner has
 * answered would hint at the answer. A point that is not there is never named.
 */
export const habitNamed = (point: PointState | undefined): boolean => point !== undefined && (point.done || point.read !== undefined);
