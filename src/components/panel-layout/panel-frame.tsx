"use client";

// One panel's frame (refactor M5b): a header with its name, a ▾ fold button in wide strips and phones, and a ⋯ menu
// to move it (Left / Right / Top / Bottom, up, down, Hide). On desktop the header is also a drag handle.
import { PLACES, PLACE_LABELS, canStep, type PanelLayout, type Place } from "@/core/layout/panels";
import { MenuHeading, MenuItem, MenuLine, PopMenu, usePopMenu } from "./pop-menu";
import type { PanelWhere } from "./types";
import { ChevronDown } from "@/components/icons/chevron-down";
import { ArrowUp } from "@/components/icons/arrow-up";
import { ArrowDown } from "@/components/icons/arrow-down";

export type FrameOps = {
  layout: PanelLayout;
  available: ReadonlySet<string>;
  move: (id: string, to: Place) => void;
  step: (id: string, dir: -1 | 1, scope: "place" | "shown") => void;
  toggle: (id: string) => void;
  startDrag?: (id: string, e: React.PointerEvent) => void;
};

export function PanelFrame({
  id,
  title,
  where,
  ops,
  children,
}: {
  id: string;
  title: string;
  where: PanelWhere;
  ops: FrameOps;
  children: React.ReactNode;
}) {
  const folds = where !== "side";
  const shut = folds && ops.layout.collapsed.includes(id);
  return (
    <section data-panel={id} aria-label={title} className={where === "side" ? "" : "panel p-3"}>
      <div
        onPointerDown={where === "narrow" ? undefined : (e) => ops.startDrag?.(id, e)}
        className={`flex min-h-9 items-center gap-1 ${where === "narrow" ? "" : "cursor-grab active:cursor-grabbing"} ${shut ? "" : "mb-2"}`}
        title={where === "narrow" ? undefined : "Drag to move this panel"}
      >
        {folds ? (
          <button
            type="button"
            onClick={() => ops.toggle(id)}
            aria-expanded={!shut}
            className="flex min-h-9 min-w-0 flex-1 items-center gap-1.5 text-left"
          >
            <ChevronDown size={14} aria-hidden className={`shrink-0 transition-transform ${shut ? "-rotate-90" : ""}`} />
            <h2 className="eyebrow truncate">{title}</h2>
          </button>
        ) : (
          <h2 className="eyebrow min-w-0 flex-1 truncate">{title}</h2>
        )}
        <PanelMenu id={id} title={title} narrow={where === "narrow"} ops={ops} />
      </div>
      {!shut && children}
    </section>
  );
}

function PanelMenu({ id, title, narrow, ops }: { id: string; title: string; narrow: boolean; ops: FrameOps }) {
  const m = usePopMenu();
  const here = ops.layout.place[id];
  const scope = narrow ? "shown" : "place";
  const act = (f: () => void) => () => {
    f();
    m.close();
  };
  return (
    <>
      <button
        ref={m.button}
        type="button"
        onClick={m.toggle}
        // The menu button isn't a drag handle.
        onPointerDown={(e) => e.stopPropagation()}
        aria-haspopup="menu"
        aria-expanded={m.open}
        aria-label={`Move or hide ${title}`}
        title="Move or hide this panel"
        className="grid h-9 w-9 shrink-0 place-items-center text-lg leading-none opacity-70 hover:opacity-100"
      >
        ⋯
      </button>
      <PopMenu state={m} label={`${title} panel`}>
        {!narrow && (
          <>
            <MenuHeading>Move to</MenuHeading>
            {PLACES.map((p) => (
              <MenuItem key={p} checked={here === p} onClick={act(() => ops.move(id, p))}>
                {PLACE_LABELS[p]}
              </MenuItem>
            ))}
            <MenuLine />
          </>
        )}
        <MenuItem disabled={!canStep(ops.layout, id, -1, scope, ops.available)} onClick={act(() => ops.step(id, -1, scope))}>
          <ArrowUp size={14} aria-hidden className="inline-block align-[-2px]" />
          Move up
        </MenuItem>
        <MenuItem disabled={!canStep(ops.layout, id, 1, scope, ops.available)} onClick={act(() => ops.step(id, 1, scope))}>
          <ArrowDown size={14} aria-hidden className="inline-block align-[-2px]" />
          Move down
        </MenuItem>
        <MenuLine />
        <MenuItem onClick={act(() => ops.move(id, "hidden"))}>Hide</MenuItem>
      </PopMenu>
    </>
  );
}
