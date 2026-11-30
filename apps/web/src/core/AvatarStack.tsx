import type { MemberDto } from "@sierra/shared";
import { useOrg } from "./org";
import { Avatar } from "./ui";

export function AvatarStack({ userIds, max = 3, size = 26 }: { userIds: string[]; max?: number; size?: number }) {
  const { member } = useOrg();
  const people = userIds.map((id) => member(id)).filter((m): m is MemberDto => !!m);
  if (!people.length) return null;
  return (
    <span className="flex shrink-0 items-center -space-x-1.5" aria-label={people.map((p) => p.name).join(", ")}>
      {people.slice(0, max).map((p) => (
        <Avatar key={p.userId} name={p.name} size={size} />
      ))}
      {people.length > max && (
        <span className="inline-flex items-center justify-center rounded-full bg-surface-3 text-[0.625rem] font-bold text-muted ring-2 ring-surface" style={{ width: size, height: size }}>
          +{people.length - max}
        </span>
      )}
    </span>
  );
}
