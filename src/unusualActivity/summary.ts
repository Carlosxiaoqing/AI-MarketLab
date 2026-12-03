import type { UnusualActivityReport } from '../services/unusualActivityService';

const RULE_GROUPS = [
  ['ordinary_3d', '3日普通异动'],
  ['severe_10d', '10日严重异动'],
  ['severe_30d', '30日严重异动'],
] as const;

export const UNUSUAL_RULE_GROUPS = RULE_GROUPS;

export type NearestRuleSummary = {
  key: (typeof RULE_GROUPS)[number][0];
  label: string;
  direction: 'up' | 'down';
  remaining: number;
};

export function nearestRule(report: UnusualActivityReport): NearestRuleSummary | null {
  let nearest: NearestRuleSummary | null = null;
  for (const [key, label] of RULE_GROUPS) {
    const row = report[key];
    if (!row || row.deviation == null) continue;
    for (const direction of ['up', 'down'] as const) {
      const value = direction === 'up' ? row.up_remaining_pp : row.down_remaining_pp;
      if (value == null) continue;
      if (!nearest || value < nearest.remaining) nearest = { key, label, direction, remaining: value };
    }
  }
  return nearest;
}

export function formatRemaining(value: number | null | undefined, direction: 'up' | 'down'): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '数据不足';
  const n = Math.abs(Number(value));
  return (n === 0 ? '' : direction === 'down' ? '−' : '+') + n.toFixed(2) + ' 个百分点';
}
