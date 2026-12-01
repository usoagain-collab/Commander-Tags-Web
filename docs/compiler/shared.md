# Shared pieces report

Pieces several card scripts write out by hand. Each is a candidate for one named, shared rules piece in the next engine round (`npm run compiler -- shared`).

## Built-in tokens defined by hand (0)

None.


## Same token defined in 2+ scripts (3)

- **Angel** in 2 cards: Angelic Accord, Speaker of the Heavens
  - `{"abilities":[{"keyword":"flying"}],"colors":["white"],"name":"Angel","pt":[4,4],"subtypes":["Angel"],"types":["creature"]}`
- **Eldrazi Spawn** in 2 cards: Chittering Dispatcher, Glimpse the Impossible
  - `{"abilities":[{"add":"{C}","cost":[{"sacrifice":{"object":"self"}}],"kind":"mana"}],"colors":[],"name":"Eldrazi Spawn","pt":[0,1],"subtypes":["Eldrazi","Spawn"],"types":["creature"]}`
- **Inkling** in 2 cards: Fain, the Broker, Inkshield
  - `{"abilities":[{"keyword":"flying"}],"colors":["white","black"],"name":"Inkling","pt":[2,1],"subtypes":["Inkling"],"types":["creature"]}`

## Same ability written in 3+ scripts (58)

- **{"add":"{C}","cost":"{T}","kind":"mana"}** in 5 cards: Field of the Dead, Muraganda Raceway, Secret Tunnel, Starting Town, Talon Gates of Madara
  - `{"add":"{C}","cost":"{T}","kind":"mana"}`
- **{"effect":[{"dealDamage":{"amount":1,"to":"$p"}}],"kind":"triggered","when":{"as** in 5 cards: Fate Unraveler, Nekusar, the Mindrazer, Ob Nixilis, the Hate-Twisted, Razorkin Needlehead, Underworld Dreams
  - `{"effect":[{"dealDamage":{"amount":1,"to":"$p"}}],"kind":"triggered","when":{"as":{"player":"p"},"event":"draw","player":"opponent"}}`
- **{"effect":[{"draw":{"amount":1,"player":"$p"}}],"kind":"triggered","when":{"as":** in 5 cards: Dictate of Kruphix, Kami of the Crescent Moon, Nekusar, the Mindrazer, Rites of Flourishing, Spiteful Visions
  - `{"effect":[{"draw":{"amount":1,"player":"$p"}}],"kind":"triggered","when":{"as":{"player":"p"},"event":"beginStep","step":"draw"}}`
- **{"effect":[{"exile":{"as":"ex","object":"self"}},{"returnToBattlefield":{"object** in 5 cards: Azusa's Many Journeys // Likeness of the Seeker, Fable of the Mirror-Breaker // Reflection of Kiki-Jiki, The Legend of Roku // Avatar Roku, The Legend of Yangchen // Avatar Yangchen, The Restoration of Eiganjo // Architect of Restoration
  - `{"effect":[{"exile":{"as":"ex","object":"self"}},{"returnToBattlefield":{"object":"$ex","transformed":true,"underControlOf":"you"}}],"kind":"triggered","when":{"chapter":3,"event":"chapter"}}`
- **{"effects":[{"continuous":{"affects":{"attachedTo":"self"},"do":{"gainAbility":[** in 5 cards: Battle Mastery, Fireshrieker, Genji Glove, Lizard Blades, Twinblade Blessing
  - `{"effects":[{"continuous":{"affects":{"attachedTo":"self"},"do":{"gainAbility":[{"keyword":"double strike"}]},"layer":"6"}}],"kind":"static"}`
- **{"kind":"replacement","replaces":{"event":"enters","object":"self"},"self":true,** in 5 cards: Coldsteel Heart, Crossroads Village, Mirage Mesa, Uncharted Haven, Valgavoth's Lair
  - `{"kind":"replacement","replaces":{"event":"enters","object":"self"},"self":true,"with":[{"enterTapped":true},{"choose":{"as":"c","color":true}}]}`
- **{"effect":[{"dealDamage":{"amount":1,"to":"$t"}}],"kind":"triggered","targets":[** in 4 cards: Bristling Backwoods, Creosote Heath, Eroded Canyon, Jagged Barrens
  - `{"effect":[{"dealDamage":{"amount":1,"to":"$t"}}],"kind":"triggered","targets":[{"select":{"kind":"player","player":"opponent"}}],"when":{"event":"enters","object":"self"}}`
- **{"effect":[{"draw":1}],"kind":"triggered","when":{"combat":true,"event":"damage"** in 4 cards: Enduring Curiosity, Ohran Frostfang, The Indomitable, Toski, Bearer of Secrets
  - `{"effect":[{"draw":1}],"kind":"triggered","when":{"combat":true,"event":"damage","source":{"controller":"you","type":"creature"},"to":{"kind":"player"}}}`
- **{"effects":[{"continuous":{"affects":"self","do":{"addSubtypes":{"chosenType":tr** in 4 cards: Adaptive Automaton, Metallic Mimic, Roaming Throne, Titan of Littjara
  - `{"effects":[{"continuous":{"affects":"self","do":{"addSubtypes":{"chosenType":true}},"layer":"4"}}],"kind":"static"}`
- **{"effects":[{"ruleEffect":{"cantBeCountered":{"controller":"you","kind":"spell",** in 4 cards: Frenzied Baloth, Prowling Serpopard, Rhythm of the Wild, Surrak Dragonclaw
  - `{"effects":[{"ruleEffect":{"cantBeCountered":{"controller":"you","kind":"spell","type":"creature"}}}],"kind":"static"}`
- **{"effects":[{"ruleEffect":{"mustAttack":"self"}}],"kind":"static"}** in 4 cards: Darksteel Juggernaut, Ruric Thar, the Unbowed, Toski, Bearer of Secrets, Ulamog's Crusher
  - `{"effects":[{"ruleEffect":{"mustAttack":"self"}}],"kind":"static"}`
- **{"effects":[{"ruleEffect":{"player":"you","skipStep":"draw"}}],"kind":"static"}** in 4 cards: Necrodominance, Necropotence, Solitary Confinement, Wild Wasteland
  - `{"effects":[{"ruleEffect":{"player":"you","skipStep":"draw"}}],"kind":"static"}`
- **{"kind":"replacement","replaces":{"event":"putCounters","kind":"+1/+1","on":{"co** in 4 cards: Conclave Mentor, Hardened Scales, High Score, Michelangelo, Weirdness to 11
  - `{"kind":"replacement","replaces":{"event":"putCounters","kind":"+1/+1","on":{"controller":"you","type":"creature"}},"with":{"addCount":1}}`
- **{"add":"{B}","cost":"{T}","kind":"mana"}** in 3 cards: Spymaster's Vault, Susur Secundi, Void Altar, The Soul Stone
  - `{"add":"{B}","cost":"{T}","kind":"mana"}`
- **{"add":{"amount":{"count":{"controller":"you","type":"creature"}},"oneOf":["G"]}** in 3 cards: Circle of Dreams Druid, Gaea's Cradle, Growing Rites of Itlimoc // Itlimoc, Cradle of the Sun
  - `{"add":{"amount":{"count":{"controller":"you","type":"creature"}},"oneOf":["G"]},"cost":"tap","kind":"mana"}`
- **{"add":{"anyColor":1},"cost":"tap","kind":"mana","spend":{"spells":{"type":"crea** in 3 cards: Abundant Countryside, Ancient Ziggurat, Herd Heirloom
  - `{"add":{"anyColor":1},"cost":"tap","kind":"mana","spend":{"spells":{"type":"creature"}}}`
- **{"add":{"anyColor":3},"cost":"tap","kind":"mana"}** in 3 cards: Coveted Jewel, Dowsing Dagger // Lost Vale, Lotus Field
  - `{"add":{"anyColor":3},"cost":"tap","kind":"mana"}`
- **{"cost":"tap","effect":[{"addCounters":{"amount":1,"kind":"+1/+1","on":"self"}}]** in 3 cards: Crystalline Crawler, Mikaeus, the Lunarch, Tender Wildguide
  - `{"cost":"tap","effect":[{"addCounters":{"amount":1,"kind":"+1/+1","on":"self"}}],"kind":"activated"}`
- **{"cost":"tap","effect":[{"draw":1},{"discard":1}],"kind":"activated"}** in 3 cards: Matzalantli, the Great Door // The Core, Merfolk Looter, Rona, Herald of Invasion // Rona, Tolarian Obliterator
  - `{"cost":"tap","effect":[{"draw":1},{"discard":1}],"kind":"activated"}`
- **{"cost":["{2}","tap",{"sacrifice":{"object":"self"}}],"effect":[{"gainLife":3}],** in 3 cards: Gingerbrute, Heaped Harvest, Lembas
  - `{"cost":["{2}","tap",{"sacrifice":{"object":"self"}}],"effect":[{"gainLife":3}],"kind":"activated"}`
- **{"do":{"setBasePT":[{"count":{"controller":"you","type":"artifact"}},null]},"kin** in 3 cards: Bronze Guardian, Brotherhood Vertibird, Mendicant Core, Guidelight
  - `{"do":{"setBasePT":[{"count":{"controller":"you","type":"artifact"}},null]},"kind":"cda"}`
- **{"effect":[{"addMana":"{R}{R}{R}"}],"kind":"spell"}** in 3 cards: Desperate Ritual, Infernal Plunge, Pyretic Ritual
  - `{"effect":[{"addMana":"{R}{R}{R}"}],"kind":"spell"}`
- **{"effect":[{"addMana":{"mana":{"produced":true}}}],"kind":"triggered","when":{"e** in 3 cards: Mirari's Wake, Vorinclex, Voice of Hunger, Zendikar Resurgent
  - `{"effect":[{"addMana":{"mana":{"produced":true}}}],"kind":"triggered","when":{"event":"tapForMana","object":{"controller":"you","type":"land"}}}`
- **{"effect":[{"addReplacement":{"replaces":{"combat":true,"event":"damage"},"with"** in 3 cards: Constant Mists, Darkness, Fog
  - `{"effect":[{"addReplacement":{"replaces":{"combat":true,"event":"damage"},"with":{"prevent":"all"}}}],"kind":"spell"}`
- **{"effect":[{"copy":{"as":"c","object":"$t"}},{"chooseNewTargets":{"object":"$c"}** in 3 cards: Flare of Duplication, Reiterate, Reverberate
  - `{"effect":[{"copy":{"as":"c","object":"$t"}},{"chooseNewTargets":{"object":"$c"}}],"kind":"spell","targets":[{"select":{"kind":"spell","type":["instant","sorcery"]}}]}`
- **{"effect":[{"createToken":"Treasure"}],"kind":"triggered","when":{"as":{"count":** in 3 cards: Knuckles the Echidna, Professional Face-Breaker, Storm the Vault // Vault of Catlacan
  - `{"effect":[{"createToken":"Treasure"}],"kind":"triggered","when":{"as":{"count":"n"},"combat":true,"event":"damage","perPlayer":true,"source":{"controller":"you","type":"creature"},"to":{"kind":"player"}}}`
- **{"effect":[{"createToken":"Treasure"}],"kind":"triggered","when":{"event":"attac** in 3 cards: Captain Lannery Storm, Decadent Dragon // Expensive Taste, Goldspan Dragon
  - `{"effect":[{"createToken":"Treasure"}],"kind":"triggered","when":{"event":"attacks","object":"self"}}`
- **{"effect":[{"createToken":{"count":2,"token":"goblin"}}],"kind":"spell"}** in 3 cards: Dragon Fodder, Empty the Warrens, Krenko's Command
  - `{"effect":[{"createToken":{"count":2,"token":"goblin"}}],"kind":"spell"}`
- **{"effect":[{"dealDamage":{"amount":1,"to":{"select":{"kind":"player","player":"o** in 3 cards: Electrostatic Field, Erebor Flamesmith, Exalted Flamer of Tzeentch
  - `{"effect":[{"dealDamage":{"amount":1,"to":{"select":{"kind":"player","player":"opponent"}}}}],"kind":"triggered","when":{"by":"you","event":"cast","object":{"type":["instant","sorcery"]}}}`
- **{"effect":[{"destroy":{"select":{"type":"creature"}}}],"kind":"spell"}** in 3 cards: Day of Judgment, Supreme Verdict, Vanquish the Horde
  - `{"effect":[{"destroy":{"select":{"type":"creature"}}}],"kind":"spell"}`
- **{"effect":[{"draw":1}],"kind":"triggered","when":{"by":"you","event":"cast","obj** in 3 cards: Argothian Enchantress, Enchantress's Presence, Satyr Enchanter
  - `{"effect":[{"draw":1}],"kind":"triggered","when":{"by":"you","event":"cast","object":{"type":"enchantment"}}}`
- **{"effect":[{"draw":1}],"kind":"triggered","when":{"event":"zoneChange","from":"b** in 3 cards: Audacity, Chromatic Star, Ichor Wellspring
  - `{"effect":[{"draw":1}],"kind":"triggered","when":{"event":"zoneChange","from":"battlefield","object":"self","to":"graveyard"}}`
- **{"effect":[{"draw":2},{"createToken":{"count":2,"token":"Treasure"}}],"kind":"sp** in 3 cards: Big Score, Pirate's Pillage, Unexpected Windfall
  - `{"effect":[{"draw":2},{"createToken":{"count":2,"token":"Treasure"}}],"kind":"spell"}`
- **{"effect":[{"earthbend":{"amount":2,"object":"$t"}}],"kind":"triggered","targets** in 3 cards: Badgermole, Earth Kingdom General, Toph, the Blind Bandit
  - `{"effect":[{"earthbend":{"amount":2,"object":"$t"}}],"kind":"triggered","targets":[{"select":{"controller":"you","type":"land"}}],"when":{"event":"enters","object":"self"}}`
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
- **{"effects":[{"continuous":{"affects":"self","do":{"addTypes":["artifact","creatu** in 3 cards: Exploration Broodship, Hearthhull, the Worldseed, Inspirit, Flagship Vessel
  - `{"effects":[{"continuous":{"affects":"self","do":{"addTypes":["artifact","creature"]}}}],"kind":"static","station":8}`
- **{"effects":[{"continuous":{"affects":"self","do":{"modifyPT":[{"count":{"owner":** in 3 cards: Fiend Artisan, Jarad, Golgari Lich Lord, Wight of the Reliquary
  - `{"effects":[{"continuous":{"affects":"self","do":{"modifyPT":[{"count":{"owner":"you","type":"creature","zone":"graveyard"}},{"count":{"owner":"you","type":"creature","zone":"graveyard"}}]},"layer":"7c"}}],"kind":"static"}`
- **{"effects":[{"continuous":{"affects":{"controller":"you","other":true,"subtype":** in 3 cards: Merfolk Sovereign, Merrow Reejerey, Vodalian Hexcatcher
  - `{"effects":[{"continuous":{"affects":{"controller":"you","other":true,"subtype":"Merfolk","type":"creature"},"do":{"modifyPT":[1,1]},"layer":"7c"}}],"kind":"static"}`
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
- **{"effects":[{"ruleEffect":{"hasteForAbilities":{"controller":"you","type":"creat** in 3 cards: Shang-Chi, Master of Kung Fu, Thousand-Year Elixir, Tyvar, Jubilant Brawler
  - `{"effects":[{"ruleEffect":{"hasteForAbilities":{"controller":"you","type":"creature"}}}],"kind":"static"}`
- **{"effects":[{"ruleEffect":{"keepMana":{"mana":["R"],"players":"you"}}}],"kind":"** in 3 cards: Ashling, Flame Dancer, Electro, Assaulting Battery, Leyline Tyrant
  - `{"effects":[{"ruleEffect":{"keepMana":{"mana":["R"],"players":"you"}}}],"kind":"static"}`
- **{"effects":[{"ruleEffect":{"maxSpells":{"count":1,"players":"each"}}}],"kind":"s** in 3 cards: Archon of Emeria, Eidolon of Rhetoric, Rule of Law
  - `{"effects":[{"ruleEffect":{"maxSpells":{"count":1,"players":"each"}}}],"kind":"static"}`
- **{"kind":"replacement","replaces":{"controller":"opponent","event":"enters","obje** in 3 cards: Authority of the Consuls, Kinjalli's Sunwing, Urabrask the Hidden
  - `{"kind":"replacement","replaces":{"controller":"opponent","event":"enters","object":{"type":"creature"}},"with":{"enterTapped":true}}`
- **{"kind":"replacement","replaces":{"event":"enters","object":"self"},"self":true,** in 3 cards: Clone, Naga Fleshcrafter, Stunt Double
  - `{"kind":"replacement","replaces":{"event":"enters","object":"self"},"self":true,"with":[{"may":{"do":[{"choose":{"as":"orig","prompt":"Choose a creature to copy","select":{"type":"creature","zone":"battlefield"}}},{"continuous":{"affects":"self","do":{"copyOf":"$orig"}}}],"prompt":"Enter as a copy o`
- **{"kind":"replacement","replaces":{"event":"enters","object":"self"},"self":true,** in 3 cards: Genesis Hydra, Hydroid Krasis, Mikaeus, the Lunarch
  - `{"kind":"replacement","replaces":{"event":"enters","object":"self"},"self":true,"with":[{"enterWithCounters":{"amount":{"x":true},"kind":"+1/+1"}}]}`
- **{"kind":"replacement","replaces":{"event":"putCounters","kind":"+1/+1","on":{"co** in 3 cards: Branching Evolution, Corpsejack Menace, The Earth Crystal
  - `{"kind":"replacement","replaces":{"event":"putCounters","kind":"+1/+1","on":{"controller":"you","type":"creature"}},"with":{"multiplyCount":2}}`

