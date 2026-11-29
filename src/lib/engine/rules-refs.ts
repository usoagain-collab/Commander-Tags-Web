// Every Comprehensive Rules number the engine cites, in one place, so a renumbering is one edit
// (docs/engine-rules-cut.md, "Lesson for later docs"). Numbers are from the June 19, 2026 rules
// unless a note says otherwise. 613.8, 800.4a and 903.9a/b were re-read in the November 6, 2026 rules
// (docs/engine-rules-cut.md). PR 3 checked every combat, Commander, mulligan and 800.4 number it added
// against the November 6, 2026 rules, which also moved shortcuts to 733 and illegal actions to 734.

export const CR_DATE = "2026-06-19";

export const RULES = {
  turnOrder: "101.4", // APNAP order for simultaneous choices
  firstDrawSkipTwoPlayer: "103.8a",
  firstDrawMultiplayer: "103.8c",
  loopGuard: "104.4b",
  specialActions: "116.2",
  playLand: "116.2a",
  companion: "116.2g",
  priorityAfterResolve: "117.3b",
  priorityAfterCast: "117.3c",
  allPass: "117.4",
  landPerTurn: "305.2",
  intrinsicMana: "305.6",
  sorceryTiming: "307.1",
  newObject: "400.7",
  libraryTopIsHidden: "401.2",
  manaEmpties: "500.4",
  untapStep: "502",
  declareAttackers: "508.1",
  noAttackersSkip: "508.8",
  declareBlockers: "509.1",
  assignDamage: "510.1",
  firstStrikeStep: "510.4",
  endOfCombat: "511.3",
  flying: "702.9b",
  protectionBlock: "702.16f",
  trample: "702.19b",
  menace: "702.111b",
  mulligan: "103.5",
  freeMulligan: "103.5c",
  attackMultiple: "802.2",
  blockersApnap: "802.4",
  commanderTax: "903.8",
  commanderDamage: "903.10a",
  sbaCommanderDamage: "704.6c",
  playerLeftTurn: "800.4j",
  playerLeftNoTurn: "800.4k",
  cleanupDiscard: "514.1",
  cleanupDamage: "514.2",
  casting: "601.2",
  manaMidPayment: "601.2g",
  manaAbilityNoStack: "605.3",
  resolvePermanent: "608.3",
  resolveInstantSorcery: "608.2n",
  layers: "613",
  sbaLife: "704.5a",
  sbaEmptyDraw: "704.5b",
  sbaPoison: "704.5c",
  sbaToughness: "704.5f",
  sbaDamage: "704.5g",
  sbaLoyalty: "704.5i",
  sbaLegend: "704.5j",
  faceDown: "708",
  splitCards: "709.4",
  dfcFrontOnly: "712.8a",
  mdfcFaceCast: "712.8f",
  adventureExile: "715.4",
  shortcuts: "733", // 732 in June 2026; 733 since the November 6, 2026 rules
  illegalActions: "734", // 733 in June 2026; 734 since the November 6, 2026 rules
  playerLeaves: "800.4a",
  commanderToCommandSba: "903.9a",
  commanderToCommandReplacement: "903.9b",
} as const;

export type RuleKey = keyof typeof RULES;
