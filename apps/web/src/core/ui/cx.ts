import clsx, { type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// Sierra's custom theme tokens, so later classes reliably override earlier ones (e.g. `size-9` over `size-tap`).
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      spacing: ["tap", "nav", "sidebar"],
      radius: ["tag", "control", "card", "sheet"],
      shadow: ["raise", "pop", "fab"],
      container: ["content", "reading"],
      animate: ["sheet-in", "fade-in", "drawer-in"],
    },
  },
});

/** Joins class names; when two set the same property, the later one wins. */
export const cx = (...inputs: ClassValue[]) => twMerge(clsx(inputs));
