import test from "node:test";
import assert from "node:assert/strict";
import { buildReport } from "../../src/unusualActivity/engine";
import { dailyLimit, thresholdDirection, triggerPrice } from "../../src/unusualActivity/math";
import { regulatoryEvents, validateEvent } from "../../src/unusualActivity/regulatory";
import type { RegulatoryEvent } from "../../src/unusualActivity/regulatory";
import { RULES } from "../../src/unusualActivity/rules";
import { fixture, leyardInput } from "./fixture-helper";

test("Independent Leyard announcement regression: active ordinary window resets, severe windows stay separate", () => {
  const report = buildReport(leyardInput());
  assert.equal(report.ordinary_3d.deviation, fixture.expected.ordinary_deviation);
  assert.equal(report.ordinary_3d.up_remaining_pp, fixture.expected.ordinary_up_remaining);
  assert.equal(report.ordinary_3d.up_progress_pct, fixture.expected.ordinary_progress);
  assert.equal(report.ordinary_3d.basis.base_date, "2026-10-22");
  assert.equal(report.ordinary_3d.basis.sessions, 1);
  assert.equal(report.ordinary_3d.basis.mode, "announcement_reset");
  assert.equal(report.rolling_windows.ordinary_3d.deviation, 57.4589);
  assert.equal(report.severe_10d.basis.base_date, "2026-10-09");
  assert.equal(report.severe_30d.basis.base_date, "2026-09-03");
  assert.equal(report.same_direction_events_10d.up_count, 1);
  assert.equal(report.same_direction_events_10d.confirmed_up_count, 1);
  assert.equal(report.same_direction_events_10d.events[0].deviation, 34.81);
  assert.equal(report.same_direction_events_10d.events[0].start_date, "2026-10-21");
  assert.equal(report.regulatory_context.coverage_complete, false);
});
test("Independent Decimal audit matches all twelve cent-level trigger prices", () => {
  const report = buildReport(leyardInput());
  for (const [horizon, rows] of Object.entries(fixture.expected.prices)) {
    for (const [key, [up, down]] of Object.entries(rows)) {
      const row = report.projected_prices.by_horizon[horizon][key];
      assert.equal(row.up_price, up, horizon + key + " up");
      assert.equal(row.down_price, down, horizon + key + " down");
      const position = fixture.dates.indexOf(row.base_date!);
      const upThreshold = key === "ordinary_3d" ? 30 : key === "severe_10d" ? 100 : 200;
      const downThreshold = key === "ordinary_3d" ? 30 : key === "severe_10d" ? 50 : 70;
      assert.equal(thresholdDirection(up, fixture.stock[position], 3408.52, fixture.index[position], upThreshold), 1);
      assert.notEqual(thresholdDirection(Math.round((up-.01)*100)/100, fixture.stock[position],3408.52,fixture.index[position],upThreshold),1);
      assert.equal(thresholdDirection(down, fixture.stock[position],3408.52,fixture.index[position],downThreshold),-1);
      assert.notEqual(thresholdDirection(Math.round((down+.01)*100)/100,fixture.stock[position],3408.52,fixture.index[position],downThreshold),-1);
    }
  }
  const t1=report.projected_prices.by_horizon["T+1"];
  assert.equal(t1.ordinary_3d.daily_limit_up,8.78);
  assert.equal(t1.ordinary_3d.daily_limit_down,5.86);
  assert.equal(t1.ordinary_3d.up_reachable,true);
  assert.equal(t1.ordinary_3d.down_reachable,false);
  assert.equal(t1.severe_10d.up_reachable,false);
  assert.equal(report.projected_prices.by_horizon["T+2"].severe_30d.up_remaining_pp,139.4608);
});
function synthetic(closes:number[], listing_date?:string) {
  const dates=closes.map((_,n)=>new Date(Date.UTC(2026,0,n+1)).toISOString().slice(0,10));
  return { symbol:"300001.SZ",name:"测试",rule:RULES.chinext,listing_date,
    stock_rows:dates.map((date,n)=>({date,close:closes[n]})),
    index_rows:dates.map(date=>({date,close:100})),regulatory_events:[] };
}
test("Two-session upward and downward triggers reset the next session without duplicate windows",()=>{
  for(const closes of [[100,120,144,144],[100,80,64,64]]) {
    const r=buildReport(synthetic(closes));
    assert.equal(r.same_direction_events_10d.events.length,1);
    assert.equal(r.same_direction_events_10d.events[0].date,"2026-01-03");
    assert.equal(r.same_direction_events_10d.events[0].start_date,"2026-01-02");
    assert.equal(r.ordinary_3d.deviation,0);
    assert.equal(r.ordinary_3d.basis.mode,"simulated_reset");
  }
});
test("Repeated simulated triggers count independently and remain explicitly unverified",()=>{
  const r=buildReport(synthetic([100,120,144,172.8,207.36,248.832,298.5984,358.31808]));
  assert.equal(r.same_direction_events_10d.up_count,3);
  assert.equal(r.same_direction_events_10d.confirmed_up_count,0);
  assert.equal(r.same_direction_events_10d.estimated_up_count,3);
  assert.equal(r.same_direction_events_10d.coverage_complete,false);
});
test("Inclusive threshold equality and exact cent prices have no binary-float off-by-one",()=>{
  assert.equal(thresholdDirection(120,100,100,100,20),1);
  assert.equal(thresholdDirection(80,100,100,100,20),-1);
  assert.equal(thresholdDirection(119.999,100,100,100,20),0);
  assert.equal(triggerPrice(1,100,100,30,1).price,1.30);
  assert.equal(triggerPrice(1,100,100,30,-1).price,.70);
  assert.equal(triggerPrice(10,50,100,70,-1).price,null);
  assert.equal(dailyLimit(1.05,10,1),1.16);
  assert.equal(dailyLimit(1.05,10,-1),.95);
});
test("Severe reset scope is independent from ordinary-event reset and count scope",()=>{
  const original=regulatoryEvents("300296.SZ")[0];
  const severe:RegulatoryEvent={...original,id:"synthetic-severe",kind:"severe",
    event_start:"2026-10-12",event_end:"2026-10-21",published_date:"2026-10-21",
    reset_from:"2026-10-22",reset_scopes:["severe"],deviation:100};
  const r=buildReport({...leyardInput(),regulatory_events:[original,severe]});
  assert.equal(r.ordinary_3d.basis.base_date,"2026-10-22");
  assert.equal(r.severe_10d.basis.base_date,"2026-10-21");
  assert.equal(r.severe_30d.basis.base_date,"2026-10-21");
  assert.equal(r.same_direction_events_10d.confirmed_up_count,1);
  const countOnly={...severe,id:"count-reset",reset_scopes:["event_count"] as const};
  const after=buildReport({...leyardInput(),regulatory_events:[original,{...countOnly,reset_scopes:["event_count"],reset_from:"2026-10-23"}]});
  assert.equal(after.same_direction_events_10d.up_count,0);
  assert.equal(after.severe_30d.basis.base_date,"2026-09-03");
  const resume:RegulatoryEvent={...original,id:"resume-reset",kind:"reset",direction:0,deviation:null,
    published_date:"2026-10-23",reset_from:"2026-10-23",reset_scopes:["ordinary","severe","event_count"]};
  const resumed=buildReport({...leyardInput(),regulatory_events:[original,resume]});
  assert.equal(resumed.severe_30d.basis.base_date,"2026-10-22");
  assert.equal(resumed.same_direction_events_10d.up_count,0);
});
test("Explicit delayed reset dates are not silently replaced by event end plus one",()=>{
  const record={...regulatoryEvents("300296.SZ")[0],reset_from:"2026-10-26"};
  const r=buildReport({...leyardInput(),regulatory_events:[record]});
  assert.notEqual(r.ordinary_3d.basis.base_date,"2026-10-22");
  assert.equal(r.projected_prices.by_horizon["T+1"].ordinary_3d.base_date,"2026-10-23");
});
test("Future announcements never alter an earlier as-of report",()=>{
  const record={...regulatoryEvents("300296.SZ")[0],published_date:"2026-10-26",reset_from:"2026-10-27"};
  const r=buildReport({...leyardInput(),regulatory_events:[record]});
  assert.equal(r.regulatory_context.applied_events.length,0);
  assert.equal(r.same_direction_events_10d.confirmed_up_count,0);
});
test("IPO no-limit sessions do not become ordinary events; valid later short windows still trigger",()=>{
  const r=buildReport(synthetic([100,120,144,172.8,207.36,248.832,298.5984],"2026-01-01"));
  assert.equal(r.same_direction_events_10d.events.length,1);
  assert.equal(r.same_direction_events_10d.events[0].start_date,"2026-01-06");
  const early=buildReport(synthetic([100,120,144,172.8],"2026-01-01"));
  assert.equal(early.ordinary_3d.deviation,null);
  assert.equal(early.projected_prices.by_horizon["T+1"].ordinary_3d.up_price,null);
  assert.equal(early.projected_prices.by_horizon["T+1"].ordinary_3d.daily_limit_up,null);
});
test("Verified-event input rejects reversed dates and non-official or insecure sources",()=>{
  const e=regulatoryEvents("300296.SZ")[0];
  assert.throws(()=>validateEvent({...e,reset_from:"2026-10-21"}));
  assert.throws(()=>validateEvent({...e,event_start:"2026-02-31"}));
  assert.throws(()=>validateEvent({...e,source_url:"http://static.cninfo.com.cn/a.pdf"}));
  assert.throws(()=>validateEvent({...e,source_url:"https://cninfo.com.cn.evil.example/a.pdf"}));
});


