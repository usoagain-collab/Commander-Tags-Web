"use client";

// Card preview (refactor M5a): the docked panel on the right, or the floating preview that follows the mouse
// (far side, or right beside the hovered card). Either reads the editor on its own.
import { useEffect } from "react";
import { myTagHighlight } from "@/core/tags/my-tags";
import { besidePosition } from "@/lib/tags/layout-prefs";
import { CardPanel, FloatingPreview } from "../card-panel";
import { PanelMyTags } from "../my-tags-ui";
import { useEditor } from "./context";

/** The floating preview sits on the side away from the mouse (or right next to the hovered card), and goes away
 *  as soon as the mouse is off a card. */
function useFollowMouse() {
  const { floating, previewMode, setPreview, setPreviewSide, setPreviewAt } = useEditor();
  useEffect(() => {
    if (!floating) return;
    let lastCard: Element | null = null;
    let x = -1;
    let y = -1;
    const clear = () => setPreview(null);
    const viewport = () => ({ width: window.innerWidth, height: window.innerHeight });
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      x = e.clientX;
      y = e.clientY;
      setPreviewSide(x < window.innerWidth / 2 ? "right" : "left");
      const card = e.target instanceof Element ? e.target.closest("[data-preview-card]") : null;
      if (!card) {
        lastCard = null;
        return clear();
      }
      if (previewMode === "beside" && card !== lastCard) {
        lastCard = card;
        setPreviewAt(besidePosition(card.getBoundingClientRect(), viewport()));
      }
    };
    // Scrolling moves the cards without moving the mouse.
    const onScroll = () => {
      if (x < 0) return;
      const card = document.elementFromPoint(x, y)?.closest("[data-preview-card]");
      if (!card) {
        lastCard = null;
        return clear();
      }
      // The card moved under a still mouse: the beside preview follows it.
      if (previewMode === "beside") {
        lastCard = card;
        setPreviewAt(besidePosition(card.getBoundingClientRect(), viewport()));
      }
    };
    const root = document.documentElement;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    window.addEventListener("blur", clear);
    root.addEventListener("mouseleave", clear);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("scroll", onScroll, { capture: true });
      window.removeEventListener("blur", clear);
      root.removeEventListener("mouseleave", clear);
    };
  }, [floating, previewMode, setPreview, setPreviewSide, setPreviewAt]);
}

/** The floating preview, while the mouse is on a card and no card sheet is open. */
export function HoverPreview() {
  useFollowMouse();
  const ed = useEditor();
  const { floating, preview, sheet, previewMode, previewAt } = ed;
  if (!floating || !preview || sheet || (previewMode !== "float" && !previewAt)) return null;
  return (
    <FloatingPreview
      side={ed.previewSide}
      at={previewMode === "beside" ? previewAt : null}
      card={preview}
      roleKeys={ed.shownLine ? ed.lineRoleKeys(ed.shownLine) : ed.roleKeysOf(preview)}
      extra={<PanelMyTags tags={ed.myTagsOfCard(preview.oracle_id)} highlight={ed.highlight} onHighlight={() => {}} />}
      roles={ed.roles}
      tags={ed.tags}
      highlight={ed.highlight}
    />
  );
}

/** The docked preview column: the hovered card, resting on the commander. */
export function DockedPreview() {
  const ed = useEditor();
  const { shown, shownLine, highlight, toggleHighlight } = ed;
  return (
    <aside className="hidden lg:block">
      <div className="sticky top-6 max-h-[calc(100vh-3rem)] overflow-y-auto pb-6">
        <CardPanel
          card={shown}
          roleKeys={shownLine ? ed.lineRoleKeys(shownLine) : shown ? ed.roleKeysOf(shown) : []}
          extra={shown && <PanelMyTags tags={ed.myTagsOfCard(shown.oracle_id)} highlight={highlight} onHighlight={(t) => toggleHighlight(myTagHighlight(t.id))} />}
          roles={ed.roles}
          tags={ed.tags}
          highlight={highlight}
          onTag={toggleHighlight}
          onOpen={() => {
            const line = shown && ed.order.find((l) => l.card.oracle_id === shown.oracle_id);
            if (line) ed.openLine(line);
          }}
        />
      </div>
    </aside>
  );
}
