import fixture from "./fixtures/leyard-20261023.json";
import { classifyBoard } from "../../src/unusualActivity/rules";
export { fixture };
export function leyardInput() {
  return { symbol: fixture.symbol, name: fixture.name, listing_date: fixture.listing_date,
    rule: classifyBoard(fixture.symbol),
    stock_rows: fixture.dates.map((date, n) => ({date, close:fixture.stock[n]})),
    index_rows: fixture.dates.map((date, n) => ({date, close:fixture.index[n]})) };
}
