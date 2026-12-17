import { STRATEGY_DEFINITIONS } from "./strategyDefinitions";
import { generateStrategyPython } from "../services/strategyPythonService";
import type { StockSymbol, KlineInterval } from "../types/stock";
export const STRATEGY_TEMPLATES = STRATEGY_DEFINITIONS.map((definition) => ({
  ...definition,
  getPythonCode: (
    stock: StockSymbol,
    _key = "",
    period: KlineInterval = "1d",
    count = 90,
  ) => generateStrategyPython(definition.id, stock, period, count),
}));
