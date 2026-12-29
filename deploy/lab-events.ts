// The event tuple is the full persistence contract. Never accept user input as a label.
const allowed = /^((open|load|run|query|signup)\.(average|returns|drawdown|volume|strategy|export|api|migration|indicators|cases|screener|download|access)|denied\.(api|migration|indicators|cases|screener|download|access)|signup\.(key|guide)|verified\.key|(open|signup)\.home|(open|signup|install)\.ai|(open|read|download|signup|install|schedule|confirm|replace|command)\.review|open\.(practice|python|market|tools|unusual|finder|backtest)|success\.(market|python))\.(csdn|zhihu|tencent|juejin|blog|github|direct)$/;
export function validLabEvent(value: unknown): value is string {
  return typeof value === "string" && value.length <= 72 && allowed.test(value);
}
