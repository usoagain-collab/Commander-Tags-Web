"use client";

// Every panel the header and More menu open (refactor M5a). Each group's code loads the first time one of its
// panels opens, and each panel inside loads on its own too, so the deck page starts with only the deck.
import dynamic from "next/dynamic";
import { useEditor } from "./context";
import type { PanelName } from "./ui";

const FindDrawer = dynamic(() => import("./find-drawer"), { ssr: false });
const BuildPanels = dynamic(() => import("./build-panels"), { ssr: false });
const ReviewPanels = dynamic(() => import("./review-panels"), { ssr: false });
const FriendPanels = dynamic(() => import("./friend-panels"), { ssr: false });
const WelcomeTour = dynamic(() => import("../welcome-tour").then((m) => m.WelcomeTour), { ssr: false });

const BUILD: PanelName[] = ["import", "scan", "lands", "spin", "cutter"];
const REVIEW: PanelName[] = ["bracket", "stats", "compare", "similar", "history", "export"];
const FRIENDS: PanelName[] = ["share", "cobuild", "packages", "suggestions", "games"];

export function EditorOverlays() {
  const ed = useEditor();
  const { panel, readOnly } = ed;
  const open = (group: PanelName[]) => panel !== null && group.includes(panel);
  return (
    <>
      {!readOnly && (panel === "search" || panel === "suggest") && <FindDrawer />}
      {(open(BUILD) || ed.belowTarget || ed.editingPlays) && <BuildPanels />}
      {open(REVIEW) && <ReviewPanels />}
      {open(FRIENDS) && <FriendPanels />}
      {ed.touring && !readOnly && <WelcomeTour onDone={ed.endTour} />}
    </>
  );
}
