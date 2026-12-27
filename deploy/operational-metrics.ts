import { HttpError } from '../backend/common.ts';
import { RELEASE_ID } from './release.ts';
export type SafeLog = (event: Record<string, string | number | boolean>) => void;
export type MetricGroup = 'events' | 'market' | 'sdk' | 'health' | 'diagnostics' | 'blocked-api' | 'upstream-sdk' | 'upstream-public';
const codes = new Set(['none', 'python_error', 'initialization_error', 'load_timeout', 'run_timeout', 'stopped', 'unsupported', 'environment_error', 'invalid_result', 'start_error']);
export function parsePythonDiagnostic(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new HttpError(400, '诊断格式错误。');
  const data = raw as Record<string, unknown>;
  if (typeof data.outcome !== 'string' || typeof data.phase !== 'string' || typeof data.errorCode !== 'string'
    || Object.keys(data).some(key => !['outcome', 'phase', 'durationMs', 'initializationMs', 'errorCode'].includes(key))
    || !['success', 'error', 'cancelled'].includes(String(data.outcome))
    || !['initialization', 'execution'].includes(String(data.phase))
    || !codes.has(String(data.errorCode))
    || [data.durationMs, data.initializationMs].some(value => typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 3600000))
    throw new HttpError(400, '诊断格式错误。');
  return { event: 'python_run', releaseId: RELEASE_ID, outcome: String(data.outcome), phase: String(data.phase),
    durationMs: Math.round(Number(data.durationMs)), initializationMs: Math.round(Number(data.initializationMs)), errorCode: String(data.errorCode) };
}
/** Per-isolate summaries by operation group, with no URL, IP, body or credentials. */
export function createOperationalMetrics(log: SafeLog) {
  let since = Date.now(), errorSamples = 0;
  const groups = new Map<MetricGroup, { total: number; errors: number; throttled: number; durationMs: number }>();
  return (group: MetricGroup, status: number, elapsed: number) => {
    const bucket = groups.get(group) || { total: 0, errors: 0, throttled: 0, durationMs: 0 };
    bucket.total++; bucket.durationMs += Math.max(0, Math.round(elapsed));
    if (status >= 400) bucket.errors++;
    if (status === 429) bucket.throttled++;
    groups.set(group, bucket);
    if (status >= 400 && errorSamples++ < 5)
      log({ event: 'request_error', releaseId: RELEASE_ID, group, status, durationMs: Math.max(0, Math.round(elapsed)) });
    const now = Date.now();
    if (now - since >= 60000) {
      for (const [name, counts] of groups) log({ event: 'request_summary', releaseId: RELEASE_ID, group: name, windowMs: now - since,
        total: counts.total, errors: counts.errors, throttled: counts.throttled, meanDurationMs: Math.round(counts.durationMs / counts.total) });
      groups.clear(); since = now; errorSamples = 0;
    }
  };
}
