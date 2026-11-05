// Reproducible, legal-snapshot archetypes, not hand-picked winning recommendations.
// Moves are checked against each Champions learnset at fixture construction.
export function recommendationFixtures(data) {
  const names = new Map(Object.entries(data.moves).map(([id, move]) => [move.name, Number(id)]));
  const member = (slug, ability, moves, { nature = "modest", item = "none", slow = false } = {}) => {
    const mon = data.pokemon.find(mon => mon.slug === slug);
    if (!mon) throw new Error(`Missing fixture Pokémon: ${slug}`);
    const moveIds = moves.map(name => names.get(name));
    if (moveIds.some(id => !mon.moves.includes(id))) throw new Error(`Unverified fixture moves: ${slug}: ${moves}`);
    const physical = ["adamant", "brave", "jolly"].includes(nature);
    return { mon, slug, ability, item, nature, moveIds, moves: moveIds, picked: true,
      spread: { hp: slow ? 32 : 2, atk: physical ? 32 : 0, def: slow ? 2 : 0, spa: physical ? 0 : 32, spd: 0, spe: slow ? 0 : 32 } };
  };
  return {
    rain: [member("pelipper", "drizzle", ["Hurricane", "Weather Ball", "Tailwind", "Protect"]),
      member("basculegion-male", "swift-swim", ["Wave Crash", "Aqua Jet", "Shadow Ball", "Protect"], { nature: "adamant" })],
    sun: [member("torkoal", "drought", ["Eruption", "Heat Wave", "Earth Power", "Protect"], { slow: true, nature: "quiet" }),
      member("venusaur", "chlorophyll", ["Energy Ball", "Sludge Bomb", "Sleep Powder", "Protect"])],
    trickRoom: [member("farigiraf", "armor-tail", ["Trick Room", "Psychic", "Hyper Voice", "Protect"], { slow: true, nature: "quiet" }),
      member("torkoal", "drought", ["Eruption", "Heat Wave", "Earth Power", "Protect"], { slow: true, nature: "quiet" }),
      member("hatterene", "magic-bounce", ["Trick Room", "Dazzling Gleam", "Psychic", "Protect"], { slow: true, nature: "quiet" })],
    fastOffense: [member("garchomp", "rough-skin", ["Earthquake", "Dragon Claw", "Rock Slide", "Protect"], { nature: "jolly" }),
      member("hydreigon", "levitate", ["Dark Pulse", "Draco Meteor", "Heat Wave", "Protect"]),
      member("whimsicott", "prankster", ["Tailwind", "Moonblast", "Encore", "Protect"], { nature: "timid" })],
    balanced: [member("incineroar", "intimidate", ["Fake Out", "Flare Blitz", "Darkest Lariat", "Parting Shot"], { slow: true, nature: "adamant" }),
      member("hydreigon", "levitate", ["Dark Pulse", "Draco Meteor", "Heat Wave", "Protect"]),
      member("metagross", "clear-body", ["Iron Head", "Zen Headbutt", "Bullet Punch", "Protect"], { nature: "adamant" }),
      member("sinistcha", "hospitality", ["Matcha Gotcha", "Rage Powder", "Trick Room", "Protect"], { slow: true })],
    incomplete: [member("steelix", "sturdy", ["Heavy Slam", "Earthquake", "Body Press", "Protect"], { slow: true, nature: "brave" })],
  };
}
