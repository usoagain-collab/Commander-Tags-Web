// Pinned into every game state and saved log, so a replay or bug report runs on the engine it was played with.
// 0.7.2: shroud, exact X target counts, subtypes leave with their card type (205.1a).
// 0.8.0: tap and combat restrictions, "can't be blocked", no maximum hand size, shroud, Phyrexian mana and
// "choose a creature type" (the chosen type is remembered on the object, 607.2d).
// 0.8.1: an emblem's triggered abilities work in the command zone without naming it (114.4).
export const ENGINE_VERSION = "0.8.1";
