import { describe, it, expect } from 'vitest';
import { compareVersions } from '@/utils/diffUtils';
import { VersionSnapshot, FlowLine } from '@/types';

function baseLine(extra: Partial<FlowLine> = {}): FlowLine {
  return {
    id: 'l1', fromNodeId: 'a', fromAnchor: 'right', toNodeId: 'b', toAnchor: 'left',
    type: 'polyline', arrowStart: 'none', arrowEnd: 'solid', label: '', color: '#000', width: 2, ...extra,
  };
}

function snapshot(id: string, lines: FlowLine[]): VersionSnapshot {
  return { id, timestamp: 0, description: '', nodes: [], lines, groups: [], comments: [] };
}

describe('version diff includes routing state', () => {
  it('detects a changed route as a line modification', () => {
    const a = snapshot('v1', [baseLine({ routePoints: [{ x: 0, y: 0 }, { x: 10, y: 0 }] })]);
    const b = snapshot('v2', [baseLine({ routePoints: [{ x: 0, y: 0 }, { x: 10, y: 10 }] })]);
    const diffs = compareVersions(a, b);
    expect(diffs.some((d) => d.type === 'line' && d.diffType === 'modified')).toBe(true);
  });

  it('detects a change in fixed waypoints', () => {
    const a = snapshot('v1', [baseLine({ waypoints: [{ x: 5, y: 5 }] })]);
    const b = snapshot('v2', [baseLine({ waypoints: [{ x: 5, y: 9 }] })]);
    const diffs = compareVersions(a, b);
    expect(diffs.some((d) => d.type === 'line' && d.diffType === 'modified')).toBe(true);
  });

  it('detects a change in conflict state', () => {
    const a = snapshot('v1', [baseLine({ conflictWaypoints: [] })]);
    const b = snapshot('v2', [baseLine({ conflictWaypoints: [0] })]);
    const diffs = compareVersions(a, b);
    expect(diffs.some((d) => d.type === 'line' && d.diffType === 'modified')).toBe(true);
  });

  it('reports no modification when routing state is identical', () => {
    const line = baseLine({ routePoints: [{ x: 0, y: 0 }, { x: 10, y: 0 }], conflictWaypoints: [] });
    const a = snapshot('v1', [line]);
    const b = snapshot('v2', [baseLine({ routePoints: [{ x: 0, y: 0 }, { x: 10, y: 0 }], conflictWaypoints: [] })]);
    const diffs = compareVersions(a, b);
    expect(diffs.filter((d) => d.type === 'line').length).toBe(0);
  });
});
