import registry from "./regulatory-events.json";

export type ResetScope = "ordinary" | "severe" | "event_count";
export interface RegulatoryEvent {
  id: string; symbol: string; kind: "ordinary" | "severe" | "reset";
  event_start: string; event_end: string; published_date: string;
  reset_from: string; reset_scopes: ResetScope[];
  direction: number; deviation: number | null;
  source_url: string; source_title: string; note?: string;
}
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
export function validateEvent(event: RegulatoryEvent): void {
  const dates = [event.event_start, event.event_end, event.published_date, event.reset_from];
  if (!dates.every(day => datePattern.test(day) && Number.isFinite(Date.parse(day))
      && new Date(day).toISOString().slice(0, 10) === day)
    || event.event_start > event.event_end || event.reset_from <= event.event_end
    || event.published_date < event.event_end || event.reset_from < event.published_date
    || (event.kind !== "reset" && event.reset_from === event.published_date)
    || !/^\d{6}\.(SH|SZ|BJ)$/.test(event.symbol)
    || !["ordinary", "severe", "reset"].includes(event.kind)
    || (event.kind === "reset" ? event.direction !== 0 : ![1, -1].includes(event.direction))
    || !event.reset_scopes.length
    || event.reset_scopes.some(scope => !["ordinary", "severe", "event_count"].includes(scope))) {
    throw new Error("Invalid regulatory event: " + event.id);
  }
  const source = new URL(event.source_url);
  if (source.protocol !== "https:" || !["cninfo.com.cn", "szse.cn", "sse.com.cn", "bse.cn"]
    .some(domain => source.hostname === domain || source.hostname.endsWith("." + domain))) {
    throw new Error("Regulatory event needs an official source: " + event.id);
  }
}
const records = registry.events as RegulatoryEvent[];
records.forEach(validateEvent);
if (new Set(records.map(event => event.id)).size !== records.length) throw new Error("Duplicate regulatory event id");
export const REGULATORY_VERSION = registry.version;
export const REGULATORY_REVIEWED_AT = registry.reviewed_at;
export function regulatoryEvents(symbol: string): RegulatoryEvent[] {
  return records.filter(event => event.symbol === symbol).map(event => ({ ...event, reset_scopes: [...event.reset_scopes] }));
}

