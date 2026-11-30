// Pinned into every game state and saved log, so a replay or bug report runs on the engine it was played with.
// 0.7.2: shroud, exact X target counts, subtypes leave with their card type (205.1a).
// 0.8.0: tap and combat restrictions, "can't be blocked", no maximum hand size, shroud, Phyrexian mana and
// "choose a creature type" (the chosen type is remembered on the object, 607.2d).
// 0.8.1: an emblem's triggered abilities work in the command zone without naming it (114.4).
// 0.9.0: mana from a count, commander selectors and identity, conditional statics, proliferate, other-player searches, extra land drops, sacrifice by each player, chosen color, once-a-turn and tapped-for-mana triggers.
// 0.10.0: cast and play from other zones by permission, as though it had flash, free casts while resolving, attacking selectors, mixed mana bundles, mana costs of life or a sacrifice, X counters, triggers an additional time, extra combats, new targets, reflexive triggers.
// 0.11.0: sacrificed event, restricted and uncounterable mana, X in activated costs and loyalty -X, copies with exceptions, mana spent and converge, conditions over players, draws and casts this turn, attack requirements and goad, tap-untapped and exile-from-hand costs, tokens entering attacking and myriad.
// 0.12.0: phasing, Saga chapters and lore counters, Class levels, station, spree mode costs, improvise, what a cost tapped or sacrificed ($paidSacrificed), discard of named or matching cards, total mana value, return transformed.
// 0.13.0: look at the top card any time, attack taxes (Phyrexian too, planeswalkers), can't-activate rules and split second, modes on activated abilities, evoke, warp, X and castWith in enters triggers, can't be countered by rule, card types among cards, cast-or-copy triggers, return as an enchantment.
// 0.14.0: turn memory (life gained and lost, damage taken, creatures died, tokens created, attackers and what entered this turn), untap in other players' untap steps, landwalk, rolling a die, X/X tokens, ascend and the city's blessing, greatest mana value, "when you cycle" triggers, beginning the game on the battlefield, becomes-tapped triggers.
export const ENGINE_VERSION = "0.14.0";
