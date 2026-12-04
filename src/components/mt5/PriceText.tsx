import { cn } from "@/lib/utils";

export function splitPrice(price: number, digits: number) {
  const s = price.toFixed(digits);
  if (digits >= 3) return { prefix: s.slice(0, -3), big: s.slice(-3, -1), sup: s.slice(-1) };
  return { prefix: s.slice(0, -2), big: s.slice(-2), sup: "" };
}

export function BigPrice({
  price,
  digits,
  className,
  level = false,
}: {
  price: number;
  digits: number;
  className?: string;
  /** Sit the large digits on the same baseline as the prefix instead of raising them. */
  level?: boolean;
}) {
  const { prefix, big, sup } = splitPrice(price, digits);
  return (
    <span
      className={cn(
        "font-num inline-flex leading-none",
        level ? "items-baseline" : "items-start",
        className,
      )}
    >
      <span className={cn("text-[0.68em]", !level && "self-end")}>{prefix}</span>
      <span>{big}</span>
      {sup && <span className="ml-px text-[0.5em]">{sup}</span>}
    </span>
  );
}
