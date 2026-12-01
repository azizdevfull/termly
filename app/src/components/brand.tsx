import { SquareTerminal } from "lucide-react";
import { cn } from "@/lib/utils";

/** Termly logo tile; `size` scales the tile and its icon together. */
export function BrandMark({ size = "sm" }: { size?: "sm" | "lg" }) {
  return (
    <span
      className={cn(
        "flex items-center justify-center bg-gradient-to-br from-emerald-500 to-teal-400 text-white",
        size === "sm"
          ? "size-6 rounded-md"
          : "size-14 rounded-2xl shadow-lg shadow-emerald-500/25",
      )}
    >
      <SquareTerminal className={size === "sm" ? "size-3.5" : "size-7"} />
    </span>
  );
}
