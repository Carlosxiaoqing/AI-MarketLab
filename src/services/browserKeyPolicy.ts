import type { CodeTab } from '../types/stock';
/** Share the current key by default; an explicit opt-out applies to every code tab. */
export function selectBrowserApiKey(tab: CodeTab | 'browser', editing: boolean, key: string, useRunKey = true) {
  if (!editing && (tab === 'snapshot' || tab === 'pandas_excel')) return '';
  return useRunKey ? key : '';
}
