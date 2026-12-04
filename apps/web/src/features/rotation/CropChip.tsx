import type { ReactNode } from "react";
import type { CropDto } from "@sierra/shared";
import { cx } from "../../core/ui";
import { useT } from "../../core/i18n";
import { cropColor, cropName } from "../fieldwork";

/**
 * A crop as a coloured chip: a dot of the crop's colour on a tint of it. The tint is mixed with the surface colour, so
 * the text stays the theme's own and reads in light and dark mode alike.
 */
export function cropTint(color: string, strength = 26) {
  return { "--crop": color, backgroundColor: `color-mix(in oklab, ${color} ${strength}%, var(--color-surface))`, borderColor: `color-mix(in oklab, ${color} 70%, var(--color-surface))` } as React.CSSProperties;
}

export function CropDot({ color, className }: { color: string; className?: string }) {
  return <span className={cx("inline-block size-2.5 shrink-0 rounded-full ring-1 ring-black/20", className)} style={{ background: color }} aria-hidden />;
}

/** The chip's content: dot, name, variety and "catch crop" when it is one. */
export function CropChipBody({ crop, compact }: { crop: CropDto; compact?: boolean }) {
  const t = useT();
  return (
    <>
      <CropDot color={cropColor(crop)} />
      <span className={cx("min-w-0", compact ? "line-clamp-2 break-words" : "truncate")}>
        <span className="font-bold">{crop.role === "catch" ? `${t("rotation.catchShort")}: ${cropName(t, crop)}` : cropName(t, crop)}</span>
        {!compact && crop.variety && <span className="font-medium opacity-75"> · {crop.variety}</span>}
      </span>
    </>
  );
}

const chipClass = "inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 text-[0.8125rem] leading-tight text-fg";

/** A crop chip; a button when `onClick` is given. */
export function CropChip({ crop, onClick, label, className, children }: { crop: CropDto; onClick?: () => void; label?: string; className?: string; children?: ReactNode }) {
  const style = cropTint(cropColor(crop), crop.role === "catch" ? 14 : 26);
  const body = (
    <>
      <CropChipBody crop={crop} />
      {children}
    </>
  );
  return onClick ? (
    <button type="button" onClick={onClick} aria-label={label} style={style} className={cx(chipClass, "min-h-8 hover:brightness-95 focus-visible:outline-2 focus-visible:outline-ring", crop.role === "catch" && "border-dashed", className)}>
      {body}
    </button>
  ) : (
    <span style={style} className={cx(chipClass, "min-h-7", crop.role === "catch" && "border-dashed", className)}>
      {body}
    </span>
  );
}
