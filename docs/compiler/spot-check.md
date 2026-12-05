# Card compiler spot check (PR 6)

25 cards picked at random from the 301 that passed (seed 6; reprinted with `spot --keep`). For each: read the
rules text and the card's Scryfall rulings, then the script and the tests. Mark it right or wrong; a wrong card
gets a test that would have caught it. Gate: at most 1 wrong.

## Result (David, Nov 29, 2026): gate passed, 0 wrong scripts

David agreed with the findings below (Nov 29, 2026): no script was wrong; the 7 were gaps in the tests and the sheet, all now covered.


7 of 25 marked wrong (7, 9, 11, 16, 18, 23, 25); the gate allows 1. Rechecked each against the engine: the scripts
for 7, 9, 11, 16, 18 and 25 already did what David expected, but the sheet didn't show it. The tests never tried a
check land that entered tapped, a fetch land that was already tapped, or cycling without the mana, and the raw JSON
writes {T} as `"tap"` and leaves cycling's {3} plus discard to the engine. Each now has a test that fails if the
script is wrong (checked by breaking the script), and every card shows a "Costs as the engine reads them" line. A
scan of all 409 scripts (tap costs, mana in costs, conditions on mana abilities, colors a land adds, keyword costs,
additional costs) found no card with these faults. 23 (Sun Titan): a misleading test name and missing tests (any permanent type, nothing that qualifies); both fixed.


## 1. Bayou

Scryfall: https://scryfall.com/search?q=oracleid%3Ab76d1ae6-ad1d-4bac-b4c3-2e03e0e84d9b

**Bayou**  · Land — Swamp Forest

> ({T}: Add {B} or {G}.)

Tests:
- enters untapped, a Swamp Forest
- taps for {B}
- taps for {G}
- has only those two mana abilities

<details><summary>Script</summary>

```json
[
 {
  "abilities": []
 }
]
```
</details>

Result: right (David).

## 2. Big Score

Scryfall: https://scryfall.com/search?q=oracleid%3Aa5cbd257-c836-493e-bb1a-76242619dea2

**Big Score** {3}{R} · Instant

> As an additional cost to cast this spell, discard a card.
> Draw two cards and create two Treasure tokens. (They're artifacts with "{T}, Sacrifice this token: Add one mana of any color.")

Tests:
- discard a card: draw two and two Treasures
- no other card to discard: the cast rolls back
- a Treasure taps and sacrifices for one mana of any color

<details><summary>Script</summary>

```json
[
 {
  "abilities": [
   {
    "kind": "cost",
    "additional": {
     "discard": {
      "select": {
       "kind": "card"
      }
     }
    }
   },
   {
    "kind": "spell",
    "effect": [
     {
      "draw": 2
     },
     {
      "createToken": {
       "token": "Treasure",
       "count": 2
      }
     }
    ]
   }
  ]
 }
]
```
</details>

Result: right (David).

## 3. Brainstorm

Scryfall: https://scryfall.com/search?q=oracleid%3A36cd2364-d113-47d1-b2c4-b088d9eb88dd

**Brainstorm** {U} · Instant

> Draw three cards, then put two cards from your hand on top of your library in any order.

Tests:
- draw three, put two back on top in the chosen order
- cards already in hand can go back

<details><summary>Script</summary>

```json
[
 {
  "abilities": [
   {
    "kind": "spell",
    "effect": [
     {
      "draw": 3
     },
     {
      "choose": {
       "select": {
        "zone": "hand",
        "owner": "you"
       },
       "count": 2,
       "ordered": true,
       "prompt": "Put two cards on top (first = top)",
       "as": "back"
      }
     },
     {
      "putOnTop": "$back"
     }
    ]
   }
  ]
 }
]
```
</details>

Result: right (David).

## 4. Branching Evolution

Scryfall: https://scryfall.com/search?q=oracleid%3A28fe909b-06e0-424c-9f75-c824a25f5865

**Branching Evolution** {2}{G} · Enchantment

> If one or more +1/+1 counters would be put on a creature you control, twice that many +1/+1 counters are put on that creature instead.

Tests:
- twice the counters on your creature, not on an opponent's
- a creature entering with counters gets twice as many (614.12)
- two of them: each applies once, four times as many (614.5)

<details><summary>Script</summary>

```json
[
 {
  "abilities": [
   {
    "kind": "replacement",
    "replaces": {
     "event": "putCounters",
     "kind": "+1/+1",
     "on": {
      "type": "creature",
      "controller": "you"
     }
    },
    "with": {
     "multiplyCount": 2
    }
   }
  ]
 }
]
```
</details>

Result: right (David).

## 5. Chaos Warp

Scryfall: https://scryfall.com/search?q=oracleid%3A07a0cba9-8768-4fd9-a3d5-b0f83b4bf8e8

**Chaos Warp** {2}{R} · Instant

> The owner of target permanent shuffles it into their library, then reveals the top card of their library. If it's a permanent card, they put it onto the battlefield.

Tests:
- shuffle the permanent into its owner's library, reveal the top card, a permanent card comes in
- empty library: the same card is revealed and comes back as a new object

<details><summary>Script</summary>

```json
[
 {
  "abilities": [
   {
    "kind": "spell",
    "targets": [
     {
      "id": "t",
      "select": {
       "kind": "permanent"
      }
     }
    ],
    "effect": [
     {
      "forEach": {
       "player": {
        "ownerOf": "$t"
       },
       "as": "p",
       "do": [
        {
         "move": {
          "object": "$t",
          "to": "library"
         }
        },
        {
         "shuffle": "$p"
        },
        {
         "reveal": {
          "top": 1,
          "player": "$p",
          "as": "top"
         }
        },
        {
         "if": {
          "exists": {
           "zone": "library",
           "is": "$top",
           "type": [
            "artifact",
            "battle",
            "creature",
            "enchantment",
            "land",
            "planeswalker"
           ]
          }
         },
         "then": [
          {
           "move": {
            "objects": "$top",
            "to": "battlefield",
            "underControlOf": "$p"
           }
          }
         ]
        }
       ]
      }
     }
    ]
   }
  ]
 }
]
```
</details>

Result: right (David).

## 6. Cinder Glade

Scryfall: https://scryfall.com/search?q=oracleid%3Adfac0258-e148-4d7d-8ded-fc2466d9caa6

**Cinder Glade**  · Land — Mountain Forest

> ({T}: Add {R} or {G}.)
> This land enters tapped unless you control two or more basic lands.

Tests:
- with two basic lands: enters untapped
- with one basic land: enters tapped
- an opponent's basics don't count

<details><summary>Script</summary>

```json
[
 {
  "abilities": [
   {
    "kind": "replacement",
    "self": true,
    "replaces": {
     "event": "enters",
     "object": "self"
    },
    "if": {
     "compare": [
      {
       "count": {
        "type": "land",
        "supertype": "basic",
        "controller": "you"
       }
      },
      "<",
      2
     ]
    },
    "with": {
     "enterTapped": true
    }
   }
  ]
 }
]
```
</details>

Result: right (David).

## 7. Clifftop Retreat

Scryfall: https://scryfall.com/search?q=oracleid%3Ad7faa3c8-46cf-46b2-bfa4-89000307cf18

**Clifftop Retreat**  · Land

> This land enters tapped unless you control a Mountain or a Plains.
> {T}: Add {R} or {W}.

Costs as the engine reads them:
- Mana ability: {T}: add {R} or {W}, no condition

Tests:
- with a Mountain: enters untapped and taps for {R}
- with a Plains: enters untapped and pays {W} for a spell
- with only a Island: enters tapped
- under Blood Moon it loses the ability before it enters (614.12): untapped, taps for {R}
- entered tapped (only an Island): next turn it still taps for {W}
- entered tapped (only an Island): next turn it still taps for {R}

<details><summary>Script</summary>

```json
[
 {
  "abilities": [
   {
    "kind": "replacement",
    "self": true,
    "replaces": {
     "event": "enters",
     "object": "self"
    },
    "if": {
     "not": {
      "exists": {
       "controller": "you",
       "anyOf": [
        {
         "subtype": "Mountain"
        },
        {
         "subtype": "Plains"
        }
       ]
      }
     }
    },
    "with": {
     "enterTapped": true
    }
   },
   {
    "kind": "mana",
    "cost": "tap",
    "add": {
     "oneOf": [
      "R",
      "W"
     ]
    }
   }
  ]
 }
]
```
</details>

Result: David: wrong, it needs to tap for either color whatever happened with the untapped condition. Checked: the condition only decides whether it enters tapped; the mana ability has no condition. New tests: it enters tapped with only an Island, then taps for {W}, and for {R}, the next turn.

## 8. Dispatch

Scryfall: https://scryfall.com/search?q=oracleid%3A133c99c0-3652-410f-8100-68015a47af9f

**Dispatch** {W} · Instant

> Tap target creature.
> Metalcraft — If you control three or more artifacts, exile that creature.

Tests:
- taps target creature
- metalcraft: with three artifacts it also exiles the creature
- two artifacts aren't enough: only tapped

<details><summary>Script</summary>

```json
[
 {
  "abilities": [
   {
    "kind": "spell",
    "targets": [
     {
      "id": "t",
      "select": {
       "type": "creature"
      }
     }
    ],
    "effect": [
     {
      "tap": "$t"
     },
     {
      "if": {
       "compare": [
        {
         "count": {
          "type": "artifact",
          "controller": "you"
         }
        },
        ">=",
        3
       ]
      },
      "then": [
       {
        "exile": "$t"
       }
      ]
     }
    ]
   }
  ]
 }
]
```
</details>

Result: right (David).

## 9. Foreboding Ruins

Scryfall: https://scryfall.com/search?q=oracleid%3A5c87e2fa-77f1-4978-b25f-f14d227301d1

**Foreboding Ruins**  · Land

> As this land enters, you may reveal a Swamp or Mountain card from your hand. If you don't, this land enters tapped.
> {T}: Add {B} or {R}.

Costs as the engine reads them:
- Mana ability: {T}: add {B} or {R}, no condition

Tests:
- reveal a Swamp: enters untapped, taps for B
- reveal a Mountain: enters untapped, taps for R
- choosing not to reveal: enters tapped
- no Swamp or Mountain in hand: enters tapped
- entered tapped (nothing revealed): next turn it still taps for {B}
- entered tapped (nothing revealed): next turn it still taps for {R}

<details><summary>Script</summary>

```json
[
 {
  "abilities": [
   {
    "kind": "replacement",
    "self": true,
    "replaces": {
     "event": "enters",
     "object": "self"
    },
    "with": [
     {
      "choose": {
       "select": {
        "zone": "hand",
        "owner": "you",
        "subtype": [
         "Swamp",
         "Mountain"
        ],
        "other": true
       },
       "count": {
        "min": 0,
        "max": 1
       },
       "prompt": "You may reveal a Swamp or Mountain card from your hand",
       "as": "shown"
      }
     },
     {
      "reveal": {
       "objects": "$shown"
      }
     },
     {
      "if": {
       "compare": [
        {
         "count": "$shown"
        },
        "==",
        0
       ]
      },
      "then": [
       {
        "enterTapped": true
       }
      ]
     }
    ]
   },
   {
    "kind": "mana",
    "cost": "tap",
    "add": {
     "oneOf": [
      "B",
      "R"
     ]
    }
   }
  ]
 }
]
```
</details>

Result: David: wrong, same as 7. Checked: same as 7. New tests: nothing revealed, it enters tapped, then taps for {B}, and for {R}, the next turn.

## 10. Lightning Greaves

Scryfall: https://scryfall.com/search?q=oracleid%3Aca204b66-8d0c-431a-8d34-282f7c2d17da

**Lightning Greaves** {2} · Artifact — Equipment

> Equipped creature has haste and shroud. (It can't be the target of spells or abilities.)
> Equip {0}

Costs as the engine reads them:
- equip {0} (sorcery speed)

Tests:
- equip {0} attaches it to a creature you control
- equip only as a sorcery
- falls off when the creature leaves (704.5n)
- the equipped creature has haste and shroud

<details><summary>Script</summary>

```json
[
 {
  "abilities": [
   {
    "kind": "static",
    "effects": [
     {
      "continuous": {
       "layer": "6",
       "affects": {
        "attachedTo": "self"
       },
       "do": {
        "gainAbility": [
         {
          "keyword": "haste"
         },
         {
          "keyword": "shroud"
         }
        ]
       }
      }
     }
    ]
   },
   {
    "kind": "keyword",
    "keyword": "equip",
    "cost": "{0}"
   }
  ]
 }
]
```
</details>

Result: right (David).

## 11. Marsh Flats

Scryfall: https://scryfall.com/search?q=oracleid%3Adab520d0-20b4-4273-ba6b-eb07f85ea433

**Marsh Flats**  · Land

> {T}, Pay 1 life, Sacrifice this land: Search your library for a Plains or Swamp card, put it onto the battlefield, then shuffle.

Costs as the engine reads them:
- Activated ability: {T}, pay 1 life, sacrifice this

Tests:
- pay 1 life, sacrifice: Plains onto the battlefield untapped
- finds a Swamp card too
- nothing to find: the life and the land are still paid
- finds a nonbasic with the land type (Godless Shrine)
- {T} is part of the cost: an already tapped one can't be activated
- activating it taps it: it's in the graveyard and the life is paid

<details><summary>Script</summary>

```json
[
 {
  "abilities": [
   {
    "kind": "activated",
    "cost": [
     "tap",
     {
      "payLife": 1
     },
     {
      "sacrifice": {
       "object": "self"
      }
     }
    ],
    "effect": [
     {
      "search": {
       "select": {
        "kind": "card",
        "subtype": [
         "Plains",
         "Swamp"
        ]
       },
       "as": "found"
      }
     },
     {
      "move": {
       "objects": "$found",
       "to": "battlefield"
      }
     },
     {
      "shuffle": "you"
     }
    ]
   }
  ]
 }
]
```
</details>

Result: David: wrong, {T} must be part of the cost. Checked: the cost is {T}, pay 1 life, sacrifice it ("tap" in the script is {T}). New tests: a tapped one can't be activated; activating an untapped one works.

## 12. Nature's Lore

Scryfall: https://scryfall.com/search?q=oracleid%3A78826359-fe63-44ad-adc4-a17ffcd710e4

**Nature's Lore** {1}{G} · Sorcery

> Search your library for a Forest card, put that card onto the battlefield, then shuffle.

Tests:
- a Forest onto the battlefield untapped, ready to tap
- finds a nonbasic Forest card (Zagoth Triome), which still enters tapped
- no Forest: finds nothing

<details><summary>Script</summary>

```json
[
 {
  "abilities": [
   {
    "kind": "spell",
    "effect": [
     {
      "search": {
       "select": {
        "kind": "card",
        "subtype": "Forest"
       },
       "as": "found"
      }
     },
     {
      "move": {
       "objects": "$found",
       "to": "battlefield"
      }
     },
     {
      "shuffle": "you"
     }
    ]
   }
  ]
 }
]
```
</details>

Result: right (David).

## 13. Night's Whisper

Scryfall: https://scryfall.com/search?q=oracleid%3A7ffae8f8-3006-4969-a339-6d30678f87ea

**Night's Whisper** {1}{B} · Sorcery

> You draw two cards and lose 2 life.

Tests:
- draw two, lose 2 life
- drawing from a library with one card: you lose the game (704.5b)

<details><summary>Script</summary>

```json
[
 {
  "abilities": [
   {
    "kind": "spell",
    "effect": [
     {
      "draw": 2
     },
     {
      "loseLife": {
       "amount": 2,
       "player": "you"
      }
     }
    ]
   }
  ]
 }
]
```
</details>

Result: right (David).

## 14. Phyrexian Arena

Scryfall: https://scryfall.com/search?q=oracleid%3Aee579a32-a048-4335-b966-231ba731cdea

**Phyrexian Arena** {1}{B}{B} · Enchantment

> At the beginning of your upkeep, you draw a card and lose 1 life.

Tests:
- your upkeep: draw a card and lose 1 life
- not on an opponent's upkeep
- at 1 life it kills you

<details><summary>Script</summary>

```json
[
 {
  "abilities": [
   {
    "kind": "triggered",
    "when": {
     "event": "beginStep",
     "step": "upkeep",
     "turnOf": "you"
    },
    "effect": [
     {
      "draw": 1
     },
     {
      "loseLife": {
       "amount": 1,
       "player": "you"
      }
     }
    ]
   }
  ]
 }
]
```
</details>

Result: right (David).

## 15. Pongify

Scryfall: https://scryfall.com/search?q=oracleid%3A05849bd6-8f38-4031-be2b-e2aa03beb8cc

**Pongify** {U} · Instant

> Destroy target creature. It can't be regenerated. Its controller creates a 3/3 green Ape creature token.

Tests:
- destroy target creature; its controller gets a 3/3 green Ape
- it can't be regenerated
- your own creature: you get the Ape

<details><summary>Script</summary>

```json
[
 {
  "abilities": [
   {
    "kind": "spell",
    "targets": [
     {
      "id": "t",
      "select": {
       "type": "creature"
      }
     }
    ],
    "effect": [
     {
      "destroy": {
       "object": "$t",
       "noRegenerate": true
      }
     },
     {
      "createToken": {
       "token": "tok",
       "controller": {
        "controllerOf": "$t"
       }
      }
     }
    ]
   }
  ]
 }
]
```
</details>

Result: right (David).

## 16. Prismatic Vista

Scryfall: https://scryfall.com/search?q=oracleid%3A032b8a0d-491a-4a12-ab9f-689010054d5b

**Prismatic Vista**  · Land

> {T}, Pay 1 life, Sacrifice this land: Search your library for a basic land card, put it onto the battlefield, then shuffle.

Costs as the engine reads them:
- Activated ability: {T}, pay 1 life, sacrifice this

Tests:
- pay 1 life, sacrifice: a basic land onto the battlefield untapped, then shuffle
- finding nothing is allowed (no basic in the library)
- it has no mana ability
- {T} is part of the cost: an already tapped one can't be activated
- activating it taps it: it's in the graveyard and the life is paid

<details><summary>Script</summary>

```json
[
 {
  "abilities": [
   {
    "kind": "activated",
    "cost": [
     "tap",
     {
      "payLife": 1
     },
     {
      "sacrifice": {
       "object": "self"
      }
     }
    ],
    "effect": [
     {
      "search": {
       "select": {
        "kind": "card",
        "type": "land",
        "supertype": "basic"
       },
       "as": "found"
      }
     },
     {
      "move": {
       "objects": "$found",
       "to": "battlefield"
      }
     },
     {
      "shuffle": "you"
     }
    ]
   }
  ]
 }
]
```
</details>

Result: David: wrong, same as 11. Checked and tested the same way as 11.

## 17. Pyroblast

Scryfall: https://scryfall.com/search?q=oracleid%3Aecc435e2-deb1-420a-a79f-01dd08747314

**Pyroblast** {R} · Instant

> Choose one —
> • Counter target spell if it's blue.
> • Destroy target permanent if it's blue.

Tests:
- counters a blue spell
- destroys a blue permanent
- can target a nonblue spell, which isn't countered
- can target a nonblue permanent, which isn't destroyed

<details><summary>Script</summary>

```json
[
 {
  "abilities": [
   {
    "kind": "spell",
    "modes": {
     "count": 1,
     "options": [
      {
       "targets": [
        {
         "id": "t",
         "select": {
          "kind": "spell"
         }
        }
       ],
       "effect": [
        {
         "if": {
          "exists": {
           "is": "$t",
           "color": "blue"
          }
         },
         "then": [
          {
           "counter": "$t"
          }
         ]
        }
       ],
       "text": "Counter target spell if it's blue."
      },
      {
       "targets": [
        {
         "id": "t",
         "select": {
          "kind": "permanent"
         }
        }
       ],
       "effect": [
        {
         "if": {
          "exists": {
           "is": "$t",
           "color": "blue"
          }
         },
         "then": [
          {
           "destroy": "$t"
          }
         ]
        }
       ],
       "text": "Destroy target permanent if it's blue."
      }
     ]
    }
   }
  ]
 }
]
```
</details>

Result: right (David).

## 18. Savai Triome

Scryfall: https://scryfall.com/search?q=oracleid%3A00625242-9348-4ef4-b975-f2ac82fee21d

**Savai Triome**  · Land — Mountain Plains Swamp

> ({T}: Add {R}, {W}, or {B}.)
> This land enters tapped.
> Cycling {3} ({3}, Discard this card: Draw a card.)

Costs as the engine reads them:
- cycling {3}: pay {3} and discard this card

Tests:
- enters tapped
- has its land types: ability 0 is {W}, ability 2 is {R} (305.6)
- ability 2 adds {R}
- cycling {3}: discard it, draw a card
- cycling costs {3} as well as the discard: with only two lands it can't be paid
- cycling with no lands at all can't be paid

<details><summary>Script</summary>

```json
[
 {
  "abilities": [
   {
    "kind": "replacement",
    "self": true,
    "replaces": {
     "event": "enters",
     "object": "self"
    },
    "with": {
     "enterTapped": true
    }
   },
   {
    "kind": "keyword",
    "keyword": "cycling",
    "cost": "{3}"
   }
  ]
 }
]
```
</details>

Result: David: wrong, cycling is pay {3} and discard, not just discard. Checked: the engine's cycling keyword pays {3} and discards the card. New tests: with two lands, or none, cycling can't be paid and the card stays in hand.

## 19. Seat of the Synod

Scryfall: https://scryfall.com/search?q=oracleid%3A39451b4d-cd7a-40da-b457-cb51b609173f

**Seat of the Synod**  · Artifact Land

> {T}: Add {U}.

Costs as the engine reads them:
- Mana ability: {T}: add {U}, no condition

Tests:
- taps for {U}
- an artifact land
- can be destroyed as an artifact

<details><summary>Script</summary>

```json
[
 {
  "abilities": [
   {
    "kind": "mana",
    "cost": "tap",
    "add": "{U}"
   }
  ]
 }
]
```
</details>

Result: right (David).

## 20. Shamanic Revelation

Scryfall: https://scryfall.com/search?q=oracleid%3Ad1d171de-1c6d-4fb9-817a-9c689c709f3d

**Shamanic Revelation** {3}{G}{G} · Sorcery

> Draw a card for each creature you control.
> Ferocious — You gain 4 life for each creature you control with power 4 or greater.

Tests:
- a card per creature you control, 4 life per creature with power 4 or greater
- no creature with power 4 or greater: no life

<details><summary>Script</summary>

```json
[
 {
  "abilities": [
   {
    "kind": "spell",
    "effect": [
     {
      "draw": {
       "amount": {
        "count": {
         "type": "creature",
         "controller": "you"
        }
       }
      }
     },
     {
      "gainLife": {
       "amount": {
        "times": [
         4,
         {
          "count": {
           "type": "creature",
           "controller": "you",
           "power": {
            ">=": 4
           }
          }
         }
        ]
       },
       "player": "you"
      }
     }
    ]
   }
  ]
 }
]
```
</details>

Result: right (David).

## 21. Stomping Ground

Scryfall: https://scryfall.com/search?q=oracleid%3A16052b52-ade1-406f-a06b-ce7ea607fb63

**Stomping Ground**  · Land — Mountain Forest

> ({T}: Add {R} or {G}.)
> As this land enters, you may pay 2 life. If you don't, it enters tapped.

Tests:
- pay 2 life: enters untapped and taps for {G}
- don't pay: enters tapped, life unchanged
- is a Mountain Forest land: first ability adds {R}

<details><summary>Script</summary>

```json
[
 {
  "abilities": [
   {
    "kind": "replacement",
    "self": true,
    "replaces": {
     "event": "enters",
     "object": "self"
    },
    "with": [
     {
      "unless": {
       "player": "you",
       "pay": {
        "payLife": 2
       },
       "then": [
        {
         "enterTapped": true
        }
       ]
      }
     }
    ]
   }
  ]
 }
]
```
</details>

Result: right (David).

## 22. Stormcarved Coast

Scryfall: https://scryfall.com/search?q=oracleid%3A4722105b-0085-4bb8-bca1-9de0d3eb5600

**Stormcarved Coast**  · Land

> This land enters tapped unless you control two or more other lands.
> {T}: Add {U} or {R}.

Costs as the engine reads them:
- Mana ability: {T}: add {U} or {R}, no condition

Tests:
- with two other lands it enters untapped and taps for {U}
- with only one other land it enters tapped; an opponent's lands don't count
- taps for {R} too

<details><summary>Script</summary>

```json
[
 {
  "abilities": [
   {
    "kind": "replacement",
    "self": true,
    "replaces": {
     "event": "enters",
     "object": "self"
    },
    "if": {
     "compare": [
      {
       "count": {
        "type": "land",
        "controller": "you",
        "other": true
       }
      },
      "<",
      2
     ]
    },
    "with": {
     "enterTapped": true
    }
   },
   {
    "kind": "mana",
    "cost": "tap",
    "add": {
     "oneOf": [
      "U",
      "R"
     ]
    }
   }
  ]
 }
]
```
</details>

Result: right (David).

## 23. Sun Titan

Scryfall: https://scryfall.com/search?q=oracleid%3Ab2e950fb-cb7e-40a0-a311-5bbdd0477b29

**Sun Titan** {4}{W}{W} · Creature — Giant

> Vigilance
> Whenever this creature enters or attacks, you may return target permanent card with mana value 3 or less from your graveyard to the battlefield.

Tests:
- enters: return a permanent card with mana value 3 or less from your graveyard
- attacks: returns a land card from the graveyard; Sun Titan itself stays untapped (its vigilance)
- the return may be declined
- attacks: returns an enchantment (not only lands or creatures)
- enters: returns an artifact; the choices are every permanent card with mana value 3 or less
- nothing qualifies (only a 4-mana creature and an instant): no question, nothing returns
- empty graveyard: attacking with it does nothing more

<details><summary>Script</summary>

```json
[
 {
  "abilities": [
   {
    "kind": "keyword",
    "keyword": "vigilance"
   },
   {
    "kind": "triggered",
    "when": {
     "event": "enters",
     "object": "self"
    },
    "optional": true,
    "targets": [
     {
      "id": "t",
      "select": {
       "zone": "graveyard",
       "owner": "you",
       "kind": "card",
       "type": [
        "artifact",
        "creature",
        "enchantment",
        "land",
        "planeswalker",
        "battle"
       ],
       "manaValue": {
        "<=": 3
       }
      }
     }
    ],
    "effect": [
     {
      "move": {
       "object": "$t",
       "to": "battlefield"
      }
     }
    ]
   },
   {
    "kind": "triggered",
    "when": {
     "event": "attacks",
     "object": "self"
    },
    "optional": true,
    "targets": [
     {
      "id": "t",
      "select": {
       "zone": "graveyard",
       "owner": "you",
       "kind": "card",
       "type": [
        "artifact",
        "creature",
        "enchantment",
        "land",
        "planeswalker",
        "battle"
       ],
       "manaValue": {
        "<=": 3
       }
      }
     }
    ],
    "effect": [
     {
      "move": {
       "object": "$t",
       "to": "battlefield"
      }
     }
    ]
   }
  ]
 }
]
```
</details>

Result: David: wrong. The attack test's name read as if vigilance kept the returned land untapped (it means Sun Titan itself), the tests only returned lands and creatures, and nothing tested a graveyard with no card that qualifies. The script already returned any permanent card with mana value 3 or less; renamed that test and added tests for an enchantment, an artifact, the full list of choices, nothing qualifying, and an empty graveyard.

## 24. Underground Sea

Scryfall: https://scryfall.com/search?q=oracleid%3A4b22be3a-8ce1-47d1-b82e-6c3ccfb0548b

**Underground Sea**  · Land — Island Swamp

> ({T}: Add {U} or {B}.)

Tests:
- taps for U
- taps for B
- is a Island Swamp, can't tap for W
- enters untapped

<details><summary>Script</summary>

```json
[
 {
  "abilities": []
 }
]
```
</details>

Result: right (David).

## 25. Wooded Foothills

Scryfall: https://scryfall.com/search?q=oracleid%3A6587a463-a108-4854-b6d1-944e89b8c8a4

**Wooded Foothills**  · Land

> {T}, Pay 1 life, Sacrifice this land: Search your library for a Mountain or Forest card, put it onto the battlefield, then shuffle.

Costs as the engine reads them:
- Activated ability: {T}, pay 1 life, sacrifice this

Tests:
- pay 1 life, sacrifice: Mountain onto the battlefield untapped
- finds a Forest card too
- nothing to find: the life and the land are still paid
- {T} is part of the cost: an already tapped one can't be activated
- activating it taps it: it's in the graveyard and the life is paid

<details><summary>Script</summary>

```json
[
 {
  "abilities": [
   {
    "kind": "activated",
    "cost": [
     "tap",
     {
      "payLife": 1
     },
     {
      "sacrifice": {
       "object": "self"
      }
     }
    ],
    "effect": [
     {
      "search": {
       "select": {
        "kind": "card",
        "subtype": [
         "Mountain",
         "Forest"
        ]
       },
       "as": "found"
      }
     },
     {
      "move": {
       "objects": "$found",
       "to": "battlefield"
      }
     },
     {
      "shuffle": "you"
     }
    ]
   }
  ]
 }
]
```
</details>

Result: David: wrong, same as 11. Checked and tested the same way as 11.
