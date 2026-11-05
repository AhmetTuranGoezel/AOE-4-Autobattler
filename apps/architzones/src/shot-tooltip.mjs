import { partCardHtml } from './part-card.mjs';

export function shotTooltipHtml({ part, weapon, arc, type = 'physical', explosiveFlag = null }) {
  return partCardHtml({ part, weapon, arc, type, explosiveFlag, pinned: false });
}

export function tooltipPosition(anchor, size, viewport) {
  const margin = 10, gap = 16;
  const left = anchor.x + gap + size.width <= viewport.width - margin ? anchor.x + gap : anchor.x - size.width - gap;
  const top = anchor.y + gap + size.height <= viewport.height - margin ? anchor.y + gap : anchor.y - size.height - gap;
  return { x: Math.max(margin, Math.min(left, viewport.width - size.width - margin)),
    y: Math.max(margin, Math.min(top, viewport.height - size.height - margin)) };
}
