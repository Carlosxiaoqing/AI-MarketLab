import { ToolCards } from "./Research";

interface ToolsListProps {
  open: (id: string) => void;
  onOpenUnusual: () => void;
}

export function ToolsList({ open, onOpenUnusual }: ToolsListProps) {
  return (
    <section className="studio-catalog">
      <h1>小工具</h1>
      <p>从筛选、指标分析到数据导出，选择一项任务开始。</p>
      <ToolCards open={open} onOpenUnusual={onOpenUnusual} />
    </section>
  );
}
