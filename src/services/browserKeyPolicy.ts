import type { CodeTab } from '../types/stock';
export function selectBrowserApiKey(tab: CodeTab | 'browser', editing: boolean, key: string, useRunKey = !editing) {
  if (!editing && (tab === 'snapshot' || tab === 'pandas_excel')) return '';
  return useRunKey ? key : '';
}
