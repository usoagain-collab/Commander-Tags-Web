// 205.3m: every creature type, as the Comprehensive Rules of Nov 6, 2026 list them. Regenerate this list
// from the rule when a new set adds types (Time Lord is the only one that is two words).

export const CREATURE_TYPES: readonly string[] = [
  "Advisor", "Aenar", "Aetherborn", "Alien", "Ally", "Andorian", "Android", "Angel", "Antelope", "Ape", "Archer",
  "Archon", "Armadillo", "Army", "Artificer", "Assassin", "Assembly-Worker", "Astartes", "Atog", "Aurochs", "Avatar",
  "Azra", "Badger", "Bajoran", "Balloon", "Barbarian", "Bard", "Basilisk", "Bat", "Bear", "Beast", "Beaver",
  "Beeble", "Beholder", "Berserker", "Betazoid", "Bird", "Bison", "Blinkmoth", "Boar", "Bolian", "Borg", "Brikar",
  "Bringer", "Brushwagg", "Caitian", "Camarid", "Camel", "Capybara", "Cardassian", "Caribou", "Carrier", "Cat",
  "Centaur", "Child", "Chimera", "Citizen", "Cleric", "Clown", "Cockatrice", "Construct", "Coward", "Coyote", "Crab",
  "Crocodile", "Custodes", "Cyberman", "Cyclops", "C’tan", "Dalek", "Dauthi", "Demigod", "Demon", "Denobulan",
  "Deserter", "Detective", "Devil", "Dinosaur", "Djinn", "Doctor", "Dog", "Dragon", "Drake", "Dreadnought", "Drix",
  "Drone", "Druid", "Dryad", "Dwarf", "Echidna", "Edosian", "Efreet", "Egg", "El-Aurian", "Elder", "Eldrazi",
  "Elemental", "Elephant", "Elf", "Elk", "Employee", "Eternal", "Excalbian", "Eye", "Faerie", "Ferengi", "Ferret",
  "Fish", "Flagbearer", "Fox", "Fractal", "Frog", "Fungus", "Gamer", "Gamma", "Gargoyle", "Germ", "Giant", "Giraffe",
  "Gith", "Glimmer", "Gnoll", "Gnome", "Goat", "Goblin", "God", "Golem", "Gorgon", "Gorn", "Graveborn", "Gremlin",
  "Griffin", "Guest", "Hag", "Halfling", "Hamster", "Harpy", "Hedgehog", "Hellion", "Hero", "Hippo", "Hippogriff",
  "Hirogen", "Homarid", "Homunculus", "Horror", "Horse", "Human", "Hydra", "Hyena", "Illusion", "Illyrian", "Imp",
  "Incarnation", "Inhuman", "Inkling", "Inquisitor", "Insect", "Jackal", "Jellyfish", "Jem’Hadar", "Juggernaut",
  "Kangaroo", "Kavu", "Kelpien", "Kirin", "Kithkin", "Klingon", "Knight", "Kobold", "Kor", "Kraken", "Kree",
  "Kwejian", "Lamia", "Lammasu", "Lanthanite", "Leech", "Lemur", "Leviathan", "Lhurgoyf", "Licid", "Lizard", "Llama",
  "Lobster", "Manticore", "Masticore", "Medusan", "Melkotian", "Mercenary", "Merfolk", "Metathran", "Minion",
  "Minotaur", "Mite", "Mole", "Monger", "Mongoose", "Monk", "Monkey", "Moogle", "Moonfolk", "Mount", "Mouse",
  "Mutant", "Myr", "Mystic", "Nautilus", "Na’kuhl", "Necron", "Nephilim", "Nightmare", "Nightstalker", "Ninja",
  "Noble", "Noggle", "Nomad", "Nymph", "Ocampa", "Octopus", "Officer", "Ogre", "Ooze", "Orb", "Orc", "Orgg", "Orion",
  "Otter", "Ouphe", "Ox", "Oyster", "Pangolin", "Peasant", "Pegasus", "Pentavite", "Performer", "Pest",
  "Phelddagrif", "Phoenix", "Phyrexian", "Pilot", "Pincher", "Pirate", "Plant", "Platypus", "Porcupine", "Possum",
  "Praetor", "Primarch", "Prism", "Processor", "Q", "Qu", "Rabbit", "Raccoon", "Ranger", "Rat", "Rebel",
  "Reflection", "Rhino", "Rigger", "Robot", "Rogue", "Romulan", "Sable", "Salamander", "Samurai", "Sand",
  "Saproling", "Satyr", "Scarecrow", "Scientist", "Scion", "Scorpion", "Scout", "Sculpture", "Seal", "Serf",
  "Serpent", "Servo", "Shade", "Shaman", "Shapeshifter", "Shark", "Sheep", "Shi’ar", "Siren", "Skeleton", "Skrull",
  "Skunk", "Slith", "Sliver", "Sloth", "Slug", "Snail", "Snake", "Soldier", "Soltari", "Sorcerer", "Spawn",
  "Specter", "Spellshaper", "Sphinx", "Spider", "Spike", "Spirit", "Splinter", "Sponge", "Spy", "Squid", "Squirrel",
  "Starfish", "Surrakar", "Survivor", "Symbiote", "Synth", "Talaxian", "Talosian", "Tamarian", "Tellarite",
  "Tentacle", "Tetravite", "Thalakos", "Tholian", "Thopter", "Thrull", "Tiefling", "Time Lord", "Tosk", "Toy",
  "Treefolk", "Tribble", "Trill", "Trilobite", "Triskelavite", "Troll", "Turtle", "Tyranid", "Unicorn", "Utrom",
  "Vampire", "Varmint", "Vau-N’Akat", "Vedalken", "Villain", "Volver", "Vorta", "Vulcan", "Wall", "Walrus",
  "Warlock", "Warrior", "Weasel", "Weird", "Werewolf", "Whale", "Wizard", "Wolf", "Wolverine", "Wombat", "Worm",
  "Wraith", "Wurm", "Xindi", "Yeti", "Zombie", "Zubera",
];

const BY_KEY = new Map(CREATURE_TYPES.map((t) => [key(t), t]));

function key(t: string): string {
  return t.toLowerCase().replace(/['\u2019]/g, "'").replace(/\s+/g, " ").trim();
}

/** "elf", "Jem'Hadar" -> the creature type as printed ("Elf", "Jem’Hadar"); null when it isn't one. */
export function creatureTypeNamed(raw: string): string | null {
  return BY_KEY.get(key(raw)) ?? null;
}
