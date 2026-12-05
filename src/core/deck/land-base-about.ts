// Split from land-base.ts (refactor M5a): the editor shows these words without loading the planner.
/** The same words on the button's hover and at the top of the panel (phones read it here). */
export function landBaseAbout(target: number) {
  return `Fills your lands up to your Lands target (${target}). First the most-played lands that make two or more of your colors (duals, fetches, tri-lands, Command Tower and so on), then basics split by how many mana symbols of each color your spells have. Utility lands are left for you to add. One undo takes it all back.`;
}
