// Drawn icons for buttons (redesign, Dec 4, 2026). Shapes copied from lucide (ISC license, https://lucide.dev) so they
// match it exactly, but kept as plain SVG here: the lucide-react package added about 4 KB to the deck page's
// JavaScript, which sits at its 200 KB budget. To add one, copy its shapes from https://lucide.dev/icons.
// One file per icon (Dec 4, 2026): webpack keeps a module whole, so one shared icons file put every icon used anywhere
// on a page (lazy panels too) into the page's first load.
import type { ReactNode, SVGProps } from "react";

export type IconProps = SVGProps<SVGSVGElement> & { size?: number };

export function Icon({ size = 16, strokeWidth = 2, children, ...rest }: IconProps & { children: ReactNode }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      {...rest}
    >
      {children}
    </svg>
  );
}
