import { ToolCards } from "./Research";

interface ToolsListProps {
  open: (id: string) => void;
  onOpenUnusual: () => void;
}

export function ToolsList({ open, onOpenUnusual }: ToolsListProps) {
  return (
    <section className="space-y-6 py-2">
      <h1 className="text-2xl font-semibold">小工具</h1>
      <ToolCards open={open} onOpenUnusual={onOpenUnusual} />
    </section>
  );
}
