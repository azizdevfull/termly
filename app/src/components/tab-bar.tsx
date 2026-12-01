import { Home } from "lucide-react";

/** Single Welcome tab for now; host terminal tabs arrive in Phase 3. */
export function TabBar() {
  return (
    <div className="flex h-10 shrink-0 items-end gap-0.5 border-b bg-sidebar px-1.5">
      <div className="relative flex h-8 max-w-56 shrink-0 items-center gap-2 rounded-t-lg border border-b-0 bg-background pr-3 pl-3 text-[13px] text-foreground select-none">
        <span className="absolute inset-x-3 top-0 h-0.5 rounded-b bg-primary" />
        <Home className="size-3.5 shrink-0" />
        <span className="truncate">Welcome</span>
      </div>
    </div>
  );
}
