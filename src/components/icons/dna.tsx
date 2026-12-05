import { Icon, type IconProps } from "./icon";

/** Suggest's icon (David, Nov 30, 2026): two strands coming together (project redesign/dna-icon-B.svg). Never a sparkle. */
export const DnaIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 2c1 3 4 5.5 8 7 4 1.5 5 3.5 5 5s-1 3.5-5 5c-2.5 1-4 2-4.5 3" />
    <path d="M20 2c-1 3-4 5.5-8 7-4 1.5-5 3.5-5 5s1 3.5 5 5c2.5 1 4 2 4.5 3" />
    <path d="M9 12.5h6" />
    <path d="M9 15.5h6" />
  </Icon>
);
