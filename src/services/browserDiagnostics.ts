import { WEB_PREVIEW, APP_VERSION } from '../utils/deployment';
export interface PythonDiagnostic {
  outcome: 'success' | 'error' | 'cancelled';
  phase: 'initialization' | 'execution';
  durationMs: number; initializationMs: number;
  errorCode: string;
}
const counts = { success: 0, error: 0, cancelled: 0 };
let lastRun: PythonDiagnostic | null = null;
export function recordPythonDiagnostic(event: PythonDiagnostic) {
  const safe = { ...event, durationMs: Math.min(3600000, Math.max(0, Math.round(event.durationMs))),
    initializationMs: Math.min(3600000, Math.max(0, Math.round(event.initializationMs))) };
  lastRun = safe; counts[event.outcome]++;
  if (WEB_PREVIEW) void fetch('/api/diagnostics', { method: 'POST', credentials: 'omit', keepalive: true,
    headers: { 'Content-Type': 'application/json', 'X-QuantDash-Client': 'diagnostics' }, body: JSON.stringify(safe) }).catch(() => {});
}
export function getDiagnosticSummary() {
  return { version: APP_VERSION, scope: 'current-page-only', counts: { ...counts }, lastRun,
    capabilities: { worker: typeof Worker !== 'undefined', wasm: typeof WebAssembly !== 'undefined' } };
}
