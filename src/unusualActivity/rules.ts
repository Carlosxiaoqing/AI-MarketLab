export interface BoardRule {
  key: string;
  label: string;
  exchange: string;
  ordinary_deviation: number;
  same_direction_count: number;
  severe_10_up: number;
  severe_10_down: number;
  severe_30_up: number;
  severe_30_down: number;
  benchmark_symbol: string;
  benchmark_name: string;
}

function rule(key: string, label: string, exchange: string, ordinary: number,
  count: number, benchmark: string, benchmarkName: string): BoardRule {
  return { key, label, exchange, ordinary_deviation: ordinary,
    same_direction_count: count, severe_10_up: 100, severe_10_down: -50,
    severe_30_up: 200, severe_30_down: -70,
    benchmark_symbol: benchmark, benchmark_name: benchmarkName };
}

export const RULES: Record<string, BoardRule> = {
  sh_main: rule("sh_main", "沪市主板", "SH", 20, 4, "000002.SH", "上证A股指数"),
  sz_main: rule("sz_main", "深市主板", "SZ", 20, 4, "399107.SZ", "深证A股指数"),
  chinext: rule("chinext", "创业板", "SZ", 30, 3, "399102.SZ", "创业板综合指数"),
  star: rule("star", "科创板", "SH", 30, 3, "000688.SH", "上证科创板50成份指数"),
  bse: { ...rule("bse", "北交所", "BJ", 40, 3, "899050.BJ", "北证50成份指数"),
    severe_10_up: 150, severe_10_down: -60, severe_30_up: 300, severe_30_down: -75 },
};

export function normalizeCode(query: string): string | null {
  const match = /^(?:(SH|SZ|BJ)[.:]?)?(\d{6})(?:\.(SH|SZ|BJ))?$/i.exec(query.trim());
  if (!match) return null;
  const [, prefix, code, suffix] = match;
  let exchange = (suffix || prefix || "").toUpperCase();
  if (!exchange) {
    if (code.startsWith("6")) exchange = "SH";
    else if (/^(300|301|000|001|002|003)/.test(code)) exchange = "SZ";
    else if (/^[489]/.test(code)) exchange = "BJ";
    else return null;
  }
  return `${code}.${exchange}`;
}

export function classifyBoard(symbol: string): BoardRule {
  const [code, exchange] = symbol.toUpperCase().split(".");
  if (!exchange) throw new Error("证券代码缺少交易所后缀");
  if (exchange === "SH") {
    if (/^(688|689)/.test(code)) return RULES.star;
    if (code.startsWith("900")) throw new Error("暂不支持沪市 B 股");
    return RULES.sh_main;
  }
  if (exchange === "SZ") {
    if (/^(300|301)/.test(code)) return RULES.chinext;
    if (code.startsWith("200")) throw new Error("暂不支持深市 B 股");
    return RULES.sz_main;
  }
  if (exchange === "BJ") return RULES.bse;
  throw new Error("仅支持沪深北 A 股");
}
