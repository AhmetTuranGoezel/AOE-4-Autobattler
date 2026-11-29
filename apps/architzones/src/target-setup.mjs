import { technicalPart } from './spatial-combat.mjs';

export function removablePlate(part) {
  if (!part?.geometry || part.resistanceGroup !== 'Armor' || part.indestructibleTag || technicalPart(part)) return false;
  if (part.healthPool?.kind === 'frame' || part.tags.includes('Part.Decorator.ID.Frame')) return false;
  return part.tags.some(t => /^Part\.Decorator\.ID\.Armor(?:\.|$)/.test(t)) || /(?:^|_)Armor(?:_|$)/i.test(part.id);
}

export function memoizedAnalysis(calculate) {
  let key, value;
  return (enabled, inputs, ...args) => {
    if (!enabled) { key = undefined; value = undefined; return null; }
    const next = JSON.stringify(inputs);
    if (key !== next) { value = calculate(...args); key = next; }
    return value;
  };
}
