export interface WorldPoint {
  x: number;
  y: number;
}

export interface WorldRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type BoxSelectionMode = 'window' | 'crossing';

export function normalizeBoxRect(a: WorldPoint, b: WorldPoint): WorldRect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  const w = Math.abs(b.x - a.x);
  const h = Math.abs(b.y - a.y);
  return { x, y, w, h };
}

/**
 * AutoCAD marquee rule:
 * - Left -> Right (dx >= 0): Window selection (entirely enclosed nodes only)
 * - Right -> Left (dx < 0): Crossing selection (intersecting or enclosed nodes)
 */
export function getMarqueeMode(startX: number, currentX: number): BoxSelectionMode {
  return currentX >= startX ? 'window' : 'crossing';
}

export function isRectContained(outer: WorldRect, inner: WorldRect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.w <= outer.x + outer.w &&
    inner.y + inner.h <= outer.y + outer.h
  );
}

export function doRectsIntersect(a: WorldRect, b: WorldRect): boolean {
  return !(
    a.x + a.w < b.x ||
    b.x + b.w < a.x ||
    a.y + a.h < b.y ||
    b.y + b.h < a.y
  );
}

export function computeBoxSelectedNodeIds<T extends { id: string; x: number; y: number }>(
  nodes: readonly T[],
  rect: WorldRect,
  mode: BoxSelectionMode,
  nodeWidth: number,
  getNodeHeight: (node: T) => number,
): string[] {
  const out: string[] = [];
  for (const node of nodes) {
    const nodeRect: WorldRect = {
      x: node.x,
      y: node.y,
      w: nodeWidth,
      h: getNodeHeight(node),
    };
    const matched = mode === 'window'
      ? isRectContained(rect, nodeRect)
      : doRectsIntersect(rect, nodeRect);
    if (matched) out.push(node.id);
  }
  return out;
}

export function mergeBoxSelectionIds(
  baseIds: readonly string[],
  matchedIds: readonly string[],
  additive: boolean,
): string[] {
  if (!additive) return [...matchedIds];
  const seen = new Set(baseIds);
  const next = [...baseIds];
  for (const id of matchedIds) {
    if (!seen.has(id)) {
      seen.add(id);
      next.push(id);
    }
  }
  return next;
}
