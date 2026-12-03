import test from "node:test";
import assert from "node:assert/strict";
import { parseWorkspaceHash, sameRoute, serializeWorkspaceHash } from "../src/utils/workspaceRoute";

test("empty and unknown hashes default to the strategy workspace", () => {
  assert.deepEqual(parseWorkspaceHash(''), { workspace: 'strategy', toolsView: 'list' });
  assert.deepEqual(parseWorkspaceHash('#'), { workspace: 'strategy', toolsView: 'list' });
  assert.deepEqual(parseWorkspaceHash('#/unknown'), { workspace: 'strategy', toolsView: 'list' });
});

test("tools list and unusual tool are distinct routes so browser back can return to the list", () => {
  assert.deepEqual(parseWorkspaceHash('#/tools'), { workspace: 'tools', toolsView: 'list' });
  assert.deepEqual(parseWorkspaceHash('#/tools/unusual'), { workspace: 'tools', toolsView: 'unusual' });
  assert.deepEqual(parseWorkspaceHash('#/tools/unusual?symbol=600519.SH'), {
    workspace: 'tools',
    toolsView: 'unusual',
    symbol: '600519.SH',
  });
  assert.equal(serializeWorkspaceHash({ workspace: 'tools', toolsView: 'list' }), '#/tools');
  assert.equal(
    serializeWorkspaceHash({ workspace: 'tools', toolsView: 'unusual', symbol: '600519.SH' }),
    '#/tools/unusual?symbol=600519.SH',
  );
  assert.equal(
    sameRoute(
      parseWorkspaceHash('#/tools'),
      { workspace: 'tools', toolsView: 'list' },
    ),
    true,
  );
  assert.equal(
    sameRoute(
      parseWorkspaceHash('#/tools'),
      { workspace: 'tools', toolsView: 'unusual' },
    ),
    false,
  );
});

test("market and python routes round-trip, including a symbol used for workspace jumps", () => {
  assert.equal(serializeWorkspaceHash({ workspace: 'python', toolsView: 'list' }), '#/python');
  assert.equal(
    serializeWorkspaceHash({ workspace: 'market', toolsView: 'list', symbol: '00700.HK' }),
    '#/market?symbol=00700.HK',
  );
  assert.deepEqual(parseWorkspaceHash('#/market?symbol=00700.hk'), {
    workspace: 'market',
    toolsView: 'list',
    symbol: '00700.HK',
  });
  assert.deepEqual(parseWorkspaceHash('#/python'), { workspace: 'python', toolsView: 'list' });
});
