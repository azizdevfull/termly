import { cn } from "@/lib/utils";

/** Termly mark: a lowercase "t" with a block cursor. Same art as the app icon. */
export function BrandMark({ size = "sm" }: { size?: "sm" | "lg" }) {
  return (
    <svg
      viewBox="0 0 64 64"
      aria-hidden
      className={cn(
        "shrink-0 ring-1 ring-white/10",
        size === "sm" ? "size-6" : "size-14 shadow-lg shadow-black/20",
        size === "sm" ? "rounded-[5px]" : "rounded-[13px]",
      )}
    >
      <rect width="64" height="64" rx="12" fill="#16181d" />
      <g transform="translate(-2.5 -2)">
        <path
          d="M20 10h9v12h11v8H29v14c0 4 2 6 6 6h5v8h-7c-9 0-13-5-13-13V30h-6v-8h6Z"
          fill="#f6f4ef"
        />
        <rect
          x="44"
          y="50"
          width="11"
          height="8"
          fill="#ff6a3d"
          className={cn(
            size === "lg" &&
              "animate-[blink_1.1s_steps(1)_infinite] motion-reduce:animate-none",
          )}
        />
      </g>
    </svg>
  );
}
