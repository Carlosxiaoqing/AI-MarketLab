export type Workspace = 'strategy' | 'python' | 'market' | 'tools';
export type ToolsView = 'list' | 'unusual';

export interface AppRoute {
  workspace: Workspace;
  toolsView: ToolsView;
  symbol?: string;
}

const WORKSPACES = new Set<Workspace>(['strategy', 'python', 'market', 'tools']);

function normalizeSymbol(value: string | null | undefined): string | undefined {
  const trimmed = (value || '').trim();
  return trimmed ? trimmed.toUpperCase() : undefined;
}

/**
 * Parse the location hash used to keep in-app workspace state in history.
 * Empty / unknown hashes default to the strategy workspace.
 */
export function parseWorkspaceHash(hash: string): AppRoute {
  const raw = (hash || '').replace(/^#/, '');
  const trimmed = raw.replace(/^\//, '');
  if (!trimmed) return { workspace: 'strategy', toolsView: 'list' };

  const [pathPart, queryPart] = trimmed.split('?');
  const query = new URLSearchParams(queryPart || '');
  const path = pathPart.replace(/\/+$/, '');
  const symbol = normalizeSymbol(query.get('symbol'));

  if (path === 'python') return { workspace: 'python', toolsView: 'list' };
  if (path === 'market') return symbol
    ? { workspace: 'market', toolsView: 'list', symbol }
    : { workspace: 'market', toolsView: 'list' };
  if (path === 'tools' || path === 'tools/list') {
    return { workspace: 'tools', toolsView: 'list' };
  }
  if (path === 'tools/unusual') {
    return symbol
      ? { workspace: 'tools', toolsView: 'unusual', symbol }
      : { workspace: 'tools', toolsView: 'unusual' };
  }
  if (path === 'strategy' || WORKSPACES.has(path as Workspace) === false) {
    return { workspace: 'strategy', toolsView: 'list' };
  }
  return { workspace: 'strategy', toolsView: 'list' };
}

export function serializeWorkspaceHash(route: AppRoute): string {
  if (route.workspace === 'python') return '#/python';
  if (route.workspace === 'market') {
    return route.symbol ? `#/market?symbol=${encodeURIComponent(route.symbol)}` : '#/market';
  }
  if (route.workspace === 'tools') {
    if (route.toolsView === 'unusual') {
      return route.symbol
        ? `#/tools/unusual?symbol=${encodeURIComponent(route.symbol)}`
        : '#/tools/unusual';
    }
    return '#/tools';
  }
  return '#/strategy';
}

export function sameRoute(a: AppRoute, b: AppRoute): boolean {
  return a.workspace === b.workspace
    && a.toolsView === b.toolsView
    && (a.symbol || '') === (b.symbol || '');
}
