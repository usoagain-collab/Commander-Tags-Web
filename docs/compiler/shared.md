# Shared pieces report

Pieces several card scripts write out by hand. Each is a candidate for one named, shared rules piece in the next engine round (`npm run compiler -- shared`).

## Built-in tokens defined by hand (0)

None.


## Same token defined in 2+ scripts (2)

- **Angel** in 2 cards: Angelic Accord, Speaker of the Heavens
  - `{"abilities":[{"keyword":"flying"}],"colors":["white"],"name":"Angel","pt":[4,4],"subtypes":["Angel"],"types":["creature"]}`
- **Inkling** in 2 cards: Fain, the Broker, Inkshield
  - `{"abilities":[{"keyword":"flying"}],"colors":["white","black"],"name":"Inkling","pt":[2,1],"subtypes":["Inkling"],"types":["creature"]}`

## Same ability written in 3+ scripts (64)

- **{"effect":[{"draw":2}],"kind":"spell"}** in 11 cards: Corrupted Conviction, Costly Plunder, Demand Answers, Eviscerator's Insight, Laughing Mad, Quick Study, Thoughtcast, Thrill of Possibility, Tormenting Voice, Village Rites, Winged Words
  - `{"effect":[{"draw":2}],"kind":"spell"}`
- **{"cost":["{1}","tap",{"sacrifice":{"object":"self"}}],"effect":[{"draw":1}],"kin** in 10 cards: Fiery Islet, Horizon Canopy, Horizon of Progress, Mind Stone, Nurturing Peatland, Silent Clearing, Soul-Guide Lantern, Sunbaked Canyon, Vexing Bauble, Waterlogged Grove
  - `{"cost":["{1}","tap",{"sacrifice":{"object":"self"}}],"effect":[{"draw":1}],"kind":"activated"}`
- **{"add":{"anyColor":1},"cost":"{1}{T}","kind":"mana"}** in 8 cards: Abstergo Entertainment, Capital City, Daily Bugle Building, Heap Gate, Hidden Grotto, Prismatic Lens, Rumble Arena, Talon Gates of Madara
  - `{"add":{"anyColor":1},"cost":"{1}{T}","kind":"mana"}`
- **{"effect":[{"gainLife":1}],"kind":"triggered","when":{"event":"enters","object":** in 7 cards: Daxos, Blessed by the Sun, Dazzling Angel, Elas il-Kor, Sadistic Pilgrim, Hinterland Sanctifier, Lifecreed Duo, Prosperous Innkeeper, Virulent Emissary
  - `{"effect":[{"gainLife":1}],"kind":"triggered","when":{"event":"enters","object":{"controller":"you","other":true,"type":"creature"}}}`
- **{"do":{"setBasePT":[{"count":{"controller":"you","type":"land"}},{"count":{"cont** in 6 cards: Ashaya, Soul of the Wild, Beanstalk Giant // Fertile Footsteps, Cultivator Colossus, Greensleeves, Maro-Sorcerer, Lumra, Bellow of the Woods, Ulvenwald Hydra
  - `{"do":{"setBasePT":[{"count":{"controller":"you","type":"land"}},{"count":{"controller":"you","type":"land"}}]},"kind":"cda"}`
- **{"add":"{C}","cost":"{T}","kind":"mana"}** in 5 cards: Field of the Dead, Muraganda Raceway, Secret Tunnel, Starting Town, Talon Gates of Madara
  - `{"add":"{C}","cost":"{T}","kind":"mana"}`
- **{"alternative":"{0}","if":{"exists":{"commander":true,"controller":"you","zone":** in 5 cards: Deadly Rollick, Deflecting Swat, Fierce Guardianship, Flawless Maneuver, Obscuring Haze
  - `{"alternative":"{0}","if":{"exists":{"commander":true,"controller":"you","zone":"battlefield"}},"kind":"cost","name":"free"}`
- **{"effect":[{"counter":"$t"}],"kind":"spell","targets":[{"select":{"kind":"spell"** in 5 cards: Cancel, Counterspell, Flare of Denial, Force of Will, Saw It Coming
  - `{"effect":[{"counter":"$t"}],"kind":"spell","targets":[{"select":{"kind":"spell"}}]}`
- **{"effect":[{"draw":{"amount":1,"player":"$p"}}],"kind":"triggered","when":{"as":** in 5 cards: Dictate of Kruphix, Kami of the Crescent Moon, Nekusar, the Mindrazer, Rites of Flourishing, Spiteful Visions
  - `{"effect":[{"draw":{"amount":1,"player":"$p"}}],"kind":"triggered","when":{"as":{"player":"p"},"event":"beginStep","step":"draw"}}`
- **{"effect":[{"returnToBattlefield":{"becomes":{"setTypes":["enchantment"]},"objec** in 5 cards: Enduring Courage, Enduring Curiosity, Enduring Innocence, Enduring Tenacity, Enduring Vitality
  - `{"effect":[{"returnToBattlefield":{"becomes":{"setTypes":["enchantment"]},"object":"self","underControlOf":{"ownerOf":"self"}}}],"kind":"triggered","when":{"event":"dies","object":{"self":true,"type":"creature"}}}`
- **{"effects":[{"continuous":{"affects":{"controller":"you","type":"creature"},"do"** in 5 cards: Fervor, Fires of Yavimaya, Hammer of Purphoros, Maelstrom Wanderer, Urabrask the Hidden
  - `{"effects":[{"continuous":{"affects":{"controller":"you","type":"creature"},"do":{"gainAbility":[{"keyword":"haste"}]},"layer":"6"}}],"kind":"static"}`
- **{"add":{"anyColor":1},"cost":["{1}","tap"],"kind":"mana"}** in 4 cards: Conduit Pylons, Crystal Grotto, Planar Nexus, The Mycosynth Gardens
  - `{"add":{"anyColor":1},"cost":["{1}","tap"],"kind":"mana"}`
- **{"add":{"anyColor":1},"cost":["tap",{"tapUntapped":{"select":{"type":"creature"}** in 4 cards: Holdout Settlement, Scene of the Crime, Springleaf Drum, Survivors' Encampment
  - `{"add":{"anyColor":1},"cost":["tap",{"tapUntapped":{"select":{"type":"creature"}}}],"kind":"mana"}`
- **{"add":{"commanderColors":true},"cost":"tap","kind":"mana"}** in 4 cards: Arcane Signet, Command Tower, Commander's Sphere, Hidden Hideout
  - `{"add":{"commanderColors":true},"cost":"tap","kind":"mana"}`
- **{"additional":{"sacrifice":{"select":{"controller":"you","type":["artifact","cre** in 4 cards: Costly Plunder, Deadly Dispute, Eviscerator's Insight, Reckoner's Bargain
  - `{"additional":{"sacrifice":{"select":{"controller":"you","type":["artifact","creature"]}}},"kind":"cost"}`
- **{"effect":[{"addCounters":{"amount":1,"kind":"+1/+1","on":"self"}}],"kind":"trig** in 4 cards: Aerith Gainsborough, Ajani's Pridemate, Elenda's Hierophant, Voice of the Blessed
  - `{"effect":[{"addCounters":{"amount":1,"kind":"+1/+1","on":"self"}}],"kind":"triggered","when":{"change":"gain","event":"lifeChange","player":"you"}}`
- **{"effect":[{"dealDamage":{"amount":1,"to":"$p"}}],"kind":"triggered","when":{"as** in 4 cards: Fate Unraveler, Nekusar, the Mindrazer, Razorkin Needlehead, Underworld Dreams
  - `{"effect":[{"dealDamage":{"amount":1,"to":"$p"}}],"kind":"triggered","when":{"as":{"player":"p"},"event":"draw","player":"opponent"}}`
- **{"effect":[{"destroy":"$t"}],"kind":"spell","targets":[{"select":{"type":["creat** in 4 cards: Bitter Triumph, Bone Shards, Fell the Profane // Fell Mire, Hero's Downfall
  - `{"effect":[{"destroy":"$t"}],"kind":"spell","targets":[{"select":{"type":["creature","planeswalker"]}}]}`
- **{"effect":[{"draw":1}],"kind":"triggered","when":{"combat":true,"event":"damage"** in 4 cards: Enduring Curiosity, Ohran Frostfang, The Indomitable, Toski, Bearer of Secrets
  - `{"effect":[{"draw":1}],"kind":"triggered","when":{"combat":true,"event":"damage","source":{"controller":"you","type":"creature"},"to":{"kind":"player"}}}`
- **{"effect":[{"draw":3}],"kind":"spell"}** in 4 cards: Cathartic Reunion, Harmonize, Lórien Revealed, Treasure Cruise
  - `{"effect":[{"draw":3}],"kind":"spell"}`
- **{"effect":[{"search":{"as":"found","select":{"kind":"card"}}},{"move":{"objects"** in 4 cards: Demonic Tutor, Diabolic Intent, Diabolic Tutor, Profane Tutor
  - `{"effect":[{"search":{"as":"found","select":{"kind":"card"}}},{"move":{"objects":"$found","to":"hand"}},{"shuffle":"you"}],"kind":"spell"}`
- **{"effects":[{"continuous":{"affects":{"attachedTo":"self"},"do":{"modifyPT":[1,1** in 4 cards: Bitterthorn, Nissa's Animus, Goldvein Pick, Springheart Nantuko, Sword of the Animist
  - `{"effects":[{"continuous":{"affects":{"attachedTo":"self"},"do":{"modifyPT":[1,1]},"layer":"7c"}}],"kind":"static"}`
- **{"effects":[{"ruleEffect":{"cantBeCountered":{"controller":"you","kind":"spell",** in 4 cards: Frenzied Baloth, Prowling Serpopard, Rhythm of the Wild, Surrak Dragonclaw
  - `{"effects":[{"ruleEffect":{"cantBeCountered":{"controller":"you","kind":"spell","type":"creature"}}}],"kind":"static"}`
- **{"kind":"replacement","replaces":{"event":"enters","object":"self"},"self":true,** in 4 cards: Coldsteel Heart, Crossroads Village, Uncharted Haven, Valgavoth's Lair
  - `{"kind":"replacement","replaces":{"event":"enters","object":"self"},"self":true,"with":[{"enterTapped":true},{"choose":{"as":"c","color":true}}]}`
- **{"add":"{B}","cost":"{T}","kind":"mana"}** in 3 cards: Spymaster's Vault, Susur Secundi, Void Altar, The Soul Stone
  - `{"add":"{B}","cost":"{T}","kind":"mana"}`
- **{"add":{"amount":{"count":{"controller":"you","type":"creature"}},"oneOf":["G"]}** in 3 cards: Circle of Dreams Druid, Gaea's Cradle, Growing Rites of Itlimoc // Itlimoc, Cradle of the Sun
  - `{"add":{"amount":{"count":{"controller":"you","type":"creature"}},"oneOf":["G"]},"cost":"tap","kind":"mana"}`
- **{"add":{"anyColor":1},"cost":"tap","kind":"mana","spend":{"spells":{"type":"crea** in 3 cards: Abundant Countryside, Ancient Ziggurat, Herd Heirloom
  - `{"add":{"anyColor":1},"cost":"tap","kind":"mana","spend":{"spells":{"type":"creature"}}}`
- **{"add":{"anyColor":3},"cost":"tap","kind":"mana"}** in 3 cards: Coveted Jewel, Dowsing Dagger // Lost Vale, Lotus Field
  - `{"add":{"anyColor":3},"cost":"tap","kind":"mana"}`
- **{"cost":["{2}","tap",{"sacrifice":{"object":"self"}}],"effect":[{"gainLife":3}],** in 3 cards: Gingerbrute, Heaped Harvest, Lembas
  - `{"cost":["{2}","tap",{"sacrifice":{"object":"self"}}],"effect":[{"gainLife":3}],"kind":"activated"}`
- **{"effect":[{"addMana":"{R}{R}{R}"}],"kind":"spell"}** in 3 cards: Desperate Ritual, Infernal Plunge, Pyretic Ritual
  - `{"effect":[{"addMana":"{R}{R}{R}"}],"kind":"spell"}`
- **{"effect":[{"addMana":{"mana":{"produced":true}}}],"kind":"triggered","when":{"e** in 3 cards: Mirari's Wake, Vorinclex, Voice of Hunger, Zendikar Resurgent
  - `{"effect":[{"addMana":{"mana":{"produced":true}}}],"kind":"triggered","when":{"event":"tapForMana","object":{"controller":"you","type":"land"}}}`
- **{"effect":[{"addReplacement":{"replaces":{"combat":true,"event":"damage"},"with"** in 3 cards: Constant Mists, Darkness, Fog
  - `{"effect":[{"addReplacement":{"replaces":{"combat":true,"event":"damage"},"with":{"prevent":"all"}}}],"kind":"spell"}`
- **{"effect":[{"copy":{"as":"c","object":"$t"}},{"chooseNewTargets":{"object":"$c"}** in 3 cards: Flare of Duplication, Reiterate, Reverberate
  - `{"effect":[{"copy":{"as":"c","object":"$t"}},{"chooseNewTargets":{"object":"$c"}}],"kind":"spell","targets":[{"select":{"kind":"spell","type":["instant","sorcery"]}}]}`
- **{"effect":[{"counter":"$t"}],"kind":"spell","targets":[{"select":{"kind":"spell"** in 3 cards: Dovin's Veto, Fierce Guardianship, Negate
  - `{"effect":[{"counter":"$t"}],"kind":"spell","targets":[{"select":{"kind":"spell","not":{"type":"creature"}}}]}`
- **{"effect":[{"createToken":"Treasure"}],"kind":"triggered","when":{"as":{"count":** in 3 cards: Knuckles the Echidna, Professional Face-Breaker, Storm the Vault // Vault of Catlacan
  - `{"effect":[{"createToken":"Treasure"}],"kind":"triggered","when":{"as":{"count":"n"},"combat":true,"event":"damage","perPlayer":true,"source":{"controller":"you","type":"creature"},"to":{"kind":"player"}}}`
- **{"effect":[{"createToken":"Treasure"}],"kind":"triggered","when":{"event":"attac** in 3 cards: Captain Lannery Storm, Decadent Dragon // Expensive Taste, Goldspan Dragon
  - `{"effect":[{"createToken":"Treasure"}],"kind":"triggered","when":{"event":"attacks","object":"self"}}`
- **{"effect":[{"createToken":{"count":2,"token":"goblin"}}],"kind":"spell"}** in 3 cards: Dragon Fodder, Empty the Warrens, Krenko's Command
  - `{"effect":[{"createToken":{"count":2,"token":"goblin"}}],"kind":"spell"}`
- **{"effect":[{"destroy":"$t"}],"kind":"spell","targets":[{"select":{"type":"creatu** in 3 cards: Fell, Hagra Mauling // Hagra Broodpit, Murder
  - `{"effect":[{"destroy":"$t"}],"kind":"spell","targets":[{"select":{"type":"creature"}}]}`
- **{"effect":[{"destroy":"$t"}],"kind":"spell","targets":[{"select":{"type":["artif** in 3 cards: Disenchant, Krosan Grip, Naturalize
  - `{"effect":[{"destroy":"$t"}],"kind":"spell","targets":[{"select":{"type":["artifact","enchantment"]}}]}`
- **{"effect":[{"destroy":{"select":{"type":"creature"}}}],"kind":"spell"}** in 3 cards: Day of Judgment, Supreme Verdict, Vanquish the Horde
  - `{"effect":[{"destroy":{"select":{"type":"creature"}}}],"kind":"spell"}`
- **{"effect":[{"draw":1}],"kind":"triggered","when":{"by":"you","event":"cast","obj** in 3 cards: Argothian Enchantress, Enchantress's Presence, Satyr Enchanter
  - `{"effect":[{"draw":1}],"kind":"triggered","when":{"by":"you","event":"cast","object":{"type":"enchantment"}}}`
- **{"effect":[{"draw":2},{"createToken":{"count":2,"token":"Treasure"}}],"kind":"sp** in 3 cards: Big Score, Pirate's Pillage, Unexpected Windfall
  - `{"effect":[{"draw":2},{"createToken":{"count":2,"token":"Treasure"}}],"kind":"spell"}`
- **{"effect":[{"forEach":{"as":"p","do":[{"move":{"select":{"owner":"$p","zone":"ha** in 3 cards: Commit // Memory, Echo of Eons, Timetwister
  - `{"effect":[{"forEach":{"as":"p","do":[{"move":{"select":{"owner":"$p","zone":"hand"},"to":"library"}},{"move":{"select":{"owner":"$p","zone":"graveyard"},"to":"library"}},{"shuffle":"$p"}],"player":"each"}},{"forEach":{"as":"q","do":[{"draw":{"amount":7,"player":"$q"}}],"player":"each"}}],"kind":"sp`
- **{"effect":[{"look":{"as":"seen","top":2}},{"exile":{"as":"ex","objects":"$seen"}** in 3 cards: Light Up the Stage, Reckless Impulse, Wrenn's Resolve
  - `{"effect":[{"look":{"as":"seen","top":2}},{"exile":{"as":"ex","objects":"$seen"}},{"grantPermission":{"duration":"untilEndOfYourNextTurn","objects":"$ex"}}],"kind":"spell"}`
- **{"effect":[{"loseLife":{"amount":"$n","player":"$t"}}],"kind":"triggered","targe** in 3 cards: Enduring Tenacity, Sanguine Bond, Vito, Thorn of the Dusk Rose
  - `{"effect":[{"loseLife":{"amount":"$n","player":"$t"}}],"kind":"triggered","targets":[{"select":{"kind":"player","player":"opponent"}}],"when":{"as":{"amount":"n"},"change":"gain","event":"lifeChange","player":"you"}}`
- **{"effect":[{"loseLife":{"amount":1,"players":"opponents"}},{"gainLife":{"amount"** in 3 cards: Cauldron of Essence, Grave Venerations, Zulaport Cutthroat
  - `{"effect":[{"loseLife":{"amount":1,"players":"opponents"}},{"gainLife":{"amount":1,"player":"you"}}],"kind":"triggered","when":{"event":"dies","object":{"controller":"you","type":"creature"}}}`
- **{"effect":[{"loseLife":{"amount":1,"players":"opponents"}}],"kind":"triggered","** in 3 cards: Dina, Soul Steeper, Marauding Blight-Priest, Starscape Cleric
  - `{"effect":[{"loseLife":{"amount":1,"players":"opponents"}}],"kind":"triggered","when":{"change":"gain","event":"lifeChange","player":"you"}}`
- **{"effect":[{"move":{"object":"self","to":"hand"}}],"kind":"triggered","when":{"e** in 3 cards: Eye of Nidhogg, Rancor, Spine of Ish Sah
  - `{"effect":[{"move":{"object":"self","to":"hand"}}],"kind":"triggered","when":{"event":"zoneChange","from":"battlefield","object":"self","to":"graveyard"}}`
- **{"effect":[{"returnToBattlefield":{"object":{"follow":"$o","to":"graveyard"},"ta** in 3 cards: Aclazotz, Deepest Betrayal // Temple of the Dead, Ojer Kaslem, Deepest Growth // Temple of Cultivation, Ojer Taq, Deepest Foundation // Temple of Civilization
  - `{"effect":[{"returnToBattlefield":{"object":{"follow":"$o","to":"graveyard"},"tapped":true,"transformed":true,"underControlOf":{"ownerOf":"$o"}}}],"kind":"triggered","when":{"as":{"object":"o"},"event":"dies","object":"self"}}`
- **{"effect":[{"sacrifice":{"select":{"linked":"animated","zone":"battlefield"}}}],** in 3 cards: Animate Dead, Dance of the Dead, Necromancy
  - `{"effect":[{"sacrifice":{"select":{"linked":"animated","zone":"battlefield"}}}],"kind":"triggered","when":{"event":"zoneChange","from":"battlefield","object":"self"}}`
- **{"effect":[{"unless":{"pay":"{1}","player":{"controllerOf":"$t"},"then":[{"count** in 3 cards: Daze, Jwari Disruption // Jwari Ruins, Mana Tithe
  - `{"effect":[{"unless":{"pay":"{1}","player":{"controllerOf":"$t"},"then":[{"counter":"$t"}]}}],"kind":"spell","targets":[{"select":{"kind":"spell"}}]}`
- **{"effects":[{"continuous":{"affects":"self","do":{"addSubtypes":{"chosenType":tr** in 3 cards: Adaptive Automaton, Metallic Mimic, Roaming Throne
  - `{"effects":[{"continuous":{"affects":"self","do":{"addSubtypes":{"chosenType":true}},"layer":"4"}}],"kind":"static"}`
- **{"effects":[{"continuous":{"affects":"self","do":{"addTypes":["artifact","creatu** in 3 cards: Exploration Broodship, Hearthhull, the Worldseed, Inspirit, Flagship Vessel
  - `{"effects":[{"continuous":{"affects":"self","do":{"addTypes":["artifact","creature"]}}}],"kind":"static","station":8}`
- **{"effects":[{"continuous":{"affects":{"attachedTo":"self"},"do":{"gainAbility":[** in 3 cards: Fireshrieker, Genji Glove, Lizard Blades
  - `{"effects":[{"continuous":{"affects":{"attachedTo":"self"},"do":{"gainAbility":[{"keyword":"double strike"}]},"layer":"6"}}],"kind":"static"}`
- **{"effects":[{"continuous":{"affects":{"controller":"you","other":true,"subtype":** in 3 cards: Canopy Tactician, Dwynen, Gilt-Leaf Daen, Imperious Perfect
  - `{"effects":[{"continuous":{"affects":{"controller":"you","other":true,"subtype":"Elf","type":"creature"},"do":{"modifyPT":[1,1]},"layer":"7c"}}],"kind":"static"}`
- **{"effects":[{"continuous":{"affects":{"controller":"you","type":"creature"},"do"** in 3 cards: Cryptolith Rite, Elven Chorus, Enduring Vitality
  - `{"effects":[{"continuous":{"affects":{"controller":"you","type":"creature"},"do":{"gainAbility":{"add":{"anyColor":1},"cost":"tap","kind":"mana"}},"layer":"6"}}],"kind":"static"}`
- **{"effects":[{"permission":{"from":"library","what":"lands"}}],"kind":"static"}** in 3 cards: Augur of Autumn, Courser of Kruphix, Oracle of Mul Daya
  - `{"effects":[{"permission":{"from":"library","what":"lands"}}],"kind":"static"}`
- **{"effects":[{"ruleEffect":{"cantGainLife":"opponents"}}],"kind":"static"}** in 3 cards: Archfiend of Despair, Erebos, God of the Dead, The Lord of Pain
  - `{"effects":[{"ruleEffect":{"cantGainLife":"opponents"}}],"kind":"static"}`
- **{"effects":[{"ruleEffect":{"flash":true}}],"kind":"static"}** in 3 cards: High Fae Trickster, Leyline of Anticipation, Vedalken Orrery
  - `{"effects":[{"ruleEffect":{"flash":true}}],"kind":"static"}`
- **{"effects":[{"ruleEffect":{"keepMana":{"mana":["R"],"players":"you"}}}],"kind":"** in 3 cards: Ashling, Flame Dancer, Electro, Assaulting Battery, Leyline Tyrant
  - `{"effects":[{"ruleEffect":{"keepMana":{"mana":["R"],"players":"you"}}}],"kind":"static"}`
- **{"effects":[{"ruleEffect":{"maxSpells":{"count":1,"players":"each"}}}],"kind":"s** in 3 cards: Archon of Emeria, Eidolon of Rhetoric, Rule of Law
  - `{"effects":[{"ruleEffect":{"maxSpells":{"count":1,"players":"each"}}}],"kind":"static"}`
- **{"kind":"replacement","replaces":{"controller":"opponent","event":"enters","obje** in 3 cards: Authority of the Consuls, Kinjalli's Sunwing, Urabrask the Hidden
  - `{"kind":"replacement","replaces":{"controller":"opponent","event":"enters","object":{"type":"creature"}},"with":{"enterTapped":true}}`
- **{"kind":"replacement","replaces":{"event":"enters","object":"self"},"self":true,** in 3 cards: Genesis Hydra, Hydroid Krasis, Mikaeus, the Lunarch
  - `{"kind":"replacement","replaces":{"event":"enters","object":"self"},"self":true,"with":[{"enterWithCounters":{"amount":{"x":true},"kind":"+1/+1"}}]}`
- **{"kind":"replacement","replaces":{"event":"putCounters","kind":"+1/+1","on":{"co** in 3 cards: Branching Evolution, Corpsejack Menace, The Earth Crystal
  - `{"kind":"replacement","replaces":{"event":"putCounters","kind":"+1/+1","on":{"controller":"you","type":"creature"}},"with":{"multiplyCount":2}}`

