// Editorial target order, grounded in the pinned part assignments and rules.
// Patterns identify model regions, never collision volumes or shared HP pools.
const step = (title, text, pattern, evidence = 'extracted') => ({ title, text, pattern, evidence });
export const MACHINE_GUIDES = {
  bastion: [
    step('Start with the rear canister', 'The rear canister and six leg joints are WeakPoint targets. Compare their increased damage with the surrounding leg armor.', '^Weakpoint'),
    step('Joint damage has a concrete consequence', 'At 1% remaining joint HP, a rule destroys that joint\'s lower leg. The canister has a separate rule targeting an inner structure.', '^Weakpoint_01'),
    step('Inspect the layers, not the gun barrel', 'Leg plates are Armor; the barrel is Sturdy. Your weapon\'s armor bonus improves the plates, not the barrel. Exact plate-to-inner exposure links are unrecovered.', 'Armor|Weapon_01_Barrel_01', 'inspection'),
  ],
  bombardier: [
    step('Find the canister and leg joints', 'Its rear weak point and six joints have increased damage response. A joint at 1% HP destroys the corresponding lower leg.', '^Weakpoint'),
    step('Do not classify plates by their names', 'Many parts named Armor are actually Normal in this export. The damage map uses their assigned response, not their names.', '^(Armor_0|LowerLeg_01_Armor)'),
    step('Avoid spending armor bonuses on the barrel', 'The gun barrel is Sturdy. The head has a stun-propagation link to the barrel, but that is not an electric damage bonus.', '^(Head_01|Weapon_01_Barrel_01)$'),
  ],
  bully: [
    step('Prioritize the four leg weak points', 'Each joint weak point is assigned 400 HP and increased damage response. At 1% HP it destroys its corresponding lower leg.', '^Weakpoint_01'),
    step('Compare eyes and legs with the body', 'The eye and leg structures are Fragile, while the main body and weapons are Sturdy. Stun links between leg segments are separate from damage multipliers.', '^(Eye_01|LowerLeg|UpperLeg)'),
    step('Check head and leg covers', 'Use the armor inspection aid to inspect the inner structures. The exact exposure sequence and weapon-disable conditions are not established.', 'Armor', 'inspection'),
  ],
  comet: [
    step('Find the central core', 'The core is Critical and has 150 configured part HP. It takes increased damage; ordinary hull and arms are Normal.', '^Core$'),
    step('Compare the shell to the core', 'The Armor-class shell reduces damage. Inspect its overlap with the core without treating shell hiding as a verified opening sequence.', 'Armor|^Hull_01$', 'inspection'),
    step('Skip the fixed frame pieces', 'The side frames and center axis carry explicit indestructible tags. Their response values do not make them break targets.', '^Frame'),
  ],
  fireball: [
    step('Locate the Critical inner frame', 'The inner frame has 20 configured HP and increased damage response. The arms are Sturdy, not equivalent targets.', '^Frame_01$'),
    step('Look past the armor shell', 'Inspect the shell to locate the inner frame. The export does not establish which shell opening is required during its attacks.', 'Armor', 'inspection'),
  ],
  firefly: [
    step('Compare the four thrusters', 'Thrusters and the head are Fragile; the core is Critical. These take more damage than the surrounding shields.', '^Thruster|^Head$|^Core$'),
    step('Understand the lower-shield rule', 'At 1% lower-shield HP, an explicit rule destroys both wing shields. This is a shield rule, not a rule destroying all thrusters.', '^ShieldLower_01$'),
    step('Do not chase the fixed weapon', 'The weapon and its attachment are explicitly indestructible-tagged. Use the armor inspection aid to study the shield layers instead.', '^Weapon|^Shield', 'inspection'),
  ],
  hornet: [
    step('Aim for exposed movement parts', 'All four thrusters and the head are Fragile; the core is Critical. Their damage response is higher than the Armor shields.', '^Thruster|^Head_01$|^Core_01$'),
    step('Separate shields from thrusters', 'Thruster covers, hatches and shields are Armor. Looking under them is an inspection aid; their exact shared break behavior is unresolved.', 'Shield|Hatch', 'inspection'),
    step('Recognize the fixed gun', 'The weapon and weapon attachment have explicit indestructible tags. A large configured HP value is not the reason for that label.', 'weapon|WeaponAttachment'),
  ],
  hydra: [
    step('Find the three weak-point sections', 'Three WeakPoint parts have increased response; much of the gun tower is Sturdy. Armor bonuses do not improve Sturdy damage.', '^Weakpoint'),
    step('Inspect a turret consequence', 'Each turret at 1% remaining HP has an explicit destruction link to the frame. Turret-level stun propagation is also recorded separately.', '^Turret'),
    step('Treat the base as an evidence gap', 'Both base covers and Main geometry are included, but their combat assignments are missing. Gray means unknown, not invulnerable.', '^BaseCover|^Main$'),
  ],
  leaper: [
    step('Prioritize exposed leg structures', 'Upper legs, lower legs and inner leg structures are Fragile. They take increased damage without relying on an invented weak-point class.', '^UpperLeg|^LowerLeg|^Insides'),
    step('Work around the plates', 'Leg and body plates are Armor. Look under armor to compare them with the inner legs; precise opening and disable sequences remain unrecovered.', '^Armor', 'inspection'),
    step('Know what is not a break target', 'Both upper thrusters have explicit indestructible tags. The core is Normal, not Critical; its health-group destruction has a separate 1,000-damage event.', '^Thruster|^Core$'),
  ],
  matriarch: [
    step('Locate the six lower-leg weak points', 'These are increased-response targets with 6,000 configured HP each. The ordinary leg surfaces are Normal, not WeakPoint.', 'LowerLeg_01_Weakpoint'),
    step('Inspect head and leg layers', 'Inner head and lower-leg structures are Fragile. Armor inspection reveals model overlap, not a confirmed plate-by-plate destruction path.', 'Insides|Armor', 'inspection'),
    step('Keep core HP in perspective', 'The Critical core is configured at 30,000 part HP, separately from machine HP. That number alone does not establish indestructibility.', '^Core_01$'),
  ],
  pop: [
    step('Identify the Critical frame', 'Its 20-HP frame has increased damage response. The hull is Normal; this model has no assigned Armor-class surface.', '^Frame_01$'),
    step('Distinguish hull from inner frame', 'Use cutaway to inspect their overlap. No extracted chain rule establishes that removing the hull destroys the inner frame.', '^Hull_01$', 'inspection'),
  ],
  queen: [
    step('Compare joints with the leg shell', 'The six lower-leg weak points take increased damage. Ordinary ankles, feet and leg structures are Normal.', 'LowerLeg_01_Weakpoint'),
    step('Find the inner structures', 'Head and lower-leg insides are Fragile. Armor inspection helps locate them, but exact exposure and knockdown conditions are not recovered.', 'Insides|Armor', 'inspection'),
    step('Do not add the pools together', 'The Critical core has 30,000 configured part HP. It is a different measurement from the Queen\'s 23,100 machine HP, not an additional required kill pool.', '^Core_01$'),
  ],
  reclaimer: [
    step('Recognize the uniformly tough surfaces', 'All five visible surfaces, including the hatch and thrusters, are Sturdy. No increased-response target is recovered for this model.', '^Main$|^Hatch'),
    step('An armor bonus will not solve this response', 'The thrusters also use Sturdy resistance, so the weapon\'s Armor-only modifier does not apply. No thruster-disable sequence is established.', '^Thruster'),
  ],
  rocketeer: [
    step('Compare plates with the four thrusters', 'Each thruster is Fragile with 345 configured HP; each surrounding thruster plate is Armor with 24 HP. Your weapon affects plate damage separately.', '^Thruster_[LR]_0'),
    step('Look under the armor, keep the engine', 'The inspection aid hides the Armor plates only. Plate health-sharing, group removal and a plate-to-thruster destruction rule are not established.', '^ThrusterArmor', 'inspection'),
    step('Do not confuse exposure with a takedown', 'The core is Critical; the missile weapon assembly is indestructible-tagged. Removing plates, destroying thrusters and bringing the Rocketeer down are separate events.', '^Core_01$|Missile_Weapon'),
  ],
  sentinel: [
    step('Find the 225-HP weak point', 'This is the Sentinel\'s increased-response target. Its head, barrel and body are Normal, so a visible head is not automatically a weak point.', '^Weakpoint$'),
    step('Ignore the fixed orienter as a break target', 'The head orienter is explicitly indestructible-tagged. No Armor-class cover or destruction chain was recovered for this profile.', '^HeadOrienter$'),
  ],
  shredder: [
    step('Find the three Fragile thrusters', 'The three secondary thrusters take increased damage. The central primary thruster and body are Normal.', '^Thruster_02'),
    step('Compare hatches, not imagined weak points', 'Armor-class hatches reduce damage. Use the inspection aid to see their overlap; no Critical or WeakPoint class is assigned in this profile.', 'Hatch|Armor', 'inspection'),
  ],
  skulker: [
    step('Prioritize the four small thrusters', 'Each thruster is Fragile with 40 configured HP. Most other visible parts are Normal.', '^Thruster'),
    step('Use the actual armor-destruction direction', 'At 1% thruster HP, a rule destroys the associated leg-cover part. It does not say that breaking a leg cover destroys its thruster.', '^Thruster'),
    step('Names are not resistance classes', 'Its parts named BodyArmor and LegArmor are Normal in the export, not Armor-class damage restrictions.', 'BodyArmor|LegArmor'),
  ],
  snitch: [
    step('Aim for the Critical head', 'The head has 130 configured HP and increased damage response. The main frame is Normal.', '^Head_01$'),
    step('Compare the three subframes', 'These Fragile structures each have 48 HP. At 1% HP, their rules destroy the corresponding thruster and subframe records.', '^SubFrame'),
    step('Inspect its covers', 'Armor-class flaps reduce damage and respond to weapon penetration. Exact flap-to-head exposure is not recovered.', 'LargeFlap', 'inspection'),
  ],
  spotter: [
    step('Locate the Critical head', 'The head has increased response and 120 configured HP; the surrounding ring and frame are Normal.', '^Head_01$'),
    step('Do not treat the scanner root as breakable', 'The scanner root is explicitly indestructible-tagged. This profile has no Armor assignment or verified scanning-disable chain.', '^ScannerRoot$'),
  ],
  surveyor: [
    step('Find the Critical core', 'The core takes increased damage. Arms, antennae and lid surfaces are Normal and do not inherit the core\'s multiplier.', '^Core$'),
    step('Study the shell and lids', 'The Armor-class shell reduces damage. Cutaway can show its overlap with the core; the live opening sequence is not established here.', 'Armor|^Lid', 'inspection'),
    step('Skip the fixed rifle hinges', 'Both rifle hinges are indestructible-tagged Sturdy structures, not alternative high-damage targets.', '^RifleHinge'),
  ],
  tick: [
    step('Treat it as one small machine', 'The extracted static Frame has 10 configured HP. All 19 visible regions refer to that Frame, not 19 independent limb pools.', '^Body_01$'),
    step('Do not infer a limb weakness', 'No resistance assignment is recovered. Every damage-type multiplier stays unknown; gray does not mean zero damage.', 'Leg'),
  ],
  turbine: [
    step('Locate the four core sections', 'Each WeakPoint core is assigned 600 part HP and increased damage response. Most of the supporting structure is Sturdy.', '^Core_'),
    step('Compare armor to the structural frame', 'The armor reduces damage but receives the weapon\'s armor modifier. The Sturdy frame does not receive that modifier.', '^Armor|^Frame$', 'inspection'),
    step('Keep the four cores distinct', 'The export does not establish a required core-destruction order or a machine-disable sequence. Highlighting them is not a shared-pool claim.', '^Core_'),
  ],
  turret: [
    step('The body is not less effective than the head', 'All three visible parts are Normal. The export supplies no head weakness or Armor resistance class for this turret.', '^Body_01$|^Head_01$'),
    step('Do not invent a disarm sequence', 'The arm is also Normal. No extracted chain rule establishes that destroying the arm disables the whole machine.', '^Arm_01$'),
  ],
  vaporizer: [
    step('Find the eight Fragile thruster sections', 'Each section is assigned 114 HP. The eye is also Fragile and the core is Critical; the frame and thruster roots are Sturdy.', '^ThrusterPart|^Eye$|^Core$'),
    step('Use the section-to-root rule', 'A section at 1% remaining HP destroys its associated thruster root. A separate stun link uses the same destination; this is not an electric multiplier.', '^ThrusterPart'),
    step('Check covers before assuming armor resistance', 'Light covers and thruster covers are Normal, while other plates are Armor. The laser weapon assembly is indestructible-tagged.', 'Armor|^Weapon', 'inspection'),
  ],
  wasp: [
    step('Start with the four thrusters or head', 'These are Fragile; the internal core is Critical. Both classes receive increased damage compared with the Normal frame.', '^Thruster|^Head_01$|^Core_01$'),
    step('Do not spend shots breaking the rifles', 'Both light rifles have explicit indestructible tags. Their Sturdy resistance is not a verified break or disable path.', '^Weapon_'),
    step('Side covers are not Armor-class', 'Both visible side covers are Normal in this export. Its subgroup events configure zero extra destruction damage; that is not zero ordinary hit damage.', '^Armor_Side'),
  ],
};

export function guideSteps(arc) {
  return (MACHINE_GUIDES[arc.id] || []).map(s => ({ ...s, parts: arc.parts.filter(p => p.geometry && new RegExp(s.pattern, 'i').test(p.id)).map(p => p.id) }));
}
