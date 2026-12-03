import test from "node:test";
import assert from "node:assert/strict";
import { classifyBoard, normalizeCode } from "../../src/unusualActivity/rules";
import { unpackBars, ProviderError } from "../../src/unusualActivity/bars";

test("Normalize supported code formats and reject non-codes", () => {
  for (const q of ["600519", "sh600519", "SH.600519", "600519.sh"]) assert.equal(normalizeCode(q), "600519.SH");
  assert.equal(normalizeCode("300750"), "300750.SZ");
  assert.equal(normalizeCode("920001"), "920001.BJ");
  for (const q of ["贵州茅台", "123", "ABC", "123456"]) assert.equal(normalizeCode(q), null);
  assert.throws(() => classifyBoard("900901.SH"));
  assert.throws(() => classifyBoard("200001.SZ"));
});

test("Compact bars preserve SDK Shanghai date at UTC date boundary", () => {
  const rows = unpackBars({ timestamp: [Date.parse("2026-10-22T16:00:00Z")], close: [12.34] });
  assert.deepEqual(rows, [{ trade_date: "2026-10-23", close: 12.34 }]);
  assert.throws(() => unpackBars({ timestamp: [1], close: [] }), ProviderError);
});
