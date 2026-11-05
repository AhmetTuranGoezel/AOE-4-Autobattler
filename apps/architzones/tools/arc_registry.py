"""Machines with published inspection models in the pinned upstream snapshot."""

ARCS = (
    "Bastion", "Wasp", "Snitch", "Leaper",
    "Bombardier", "Bully", "Comet", "Fireball", "Firefly", "Hornet", "Hydra",
    "Matriarch", "Pop", "Queen", "Reclaimer", "Rocketeer", "Sentinel", "Shredder",
    "Skulker", "Spotter", "Surveyor", "Tick", "Turbine", "Turret", "Vaporizer",
)

WITHOUT_MODELS = (
    {"name": "Frigate Cannon", "reason": "The pinned archive publishes stats but no inspection model.",
     "documentation": "Stats/ARC/Frigate Cannon.md"},
)
