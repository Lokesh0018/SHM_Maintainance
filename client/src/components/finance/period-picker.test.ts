import { describe, expect, it } from 'vitest';
import { presetRange } from './period-picker';

describe('presetRange', () => {
  it('computes ranges from the business date', () => {
    expect(presetRange('today', '2026-12-12')).toEqual({ from: '2026-12-12', to: '2026-12-12' });
    expect(presetRange('week', '2026-12-12')).toEqual({ from: '2026-12-07', to: '2026-12-12' }); // Saturday → Monday
    expect(presetRange('month', '2026-12-12')).toEqual({ from: '2026-12-01', to: '2026-12-12' });
  });
  it('uses April-based quarters and financial years', () => {
    expect(presetRange('quarter', '2026-12-12')).toEqual({ from: '2026-10-01', to: '2026-12-12' });
    expect(presetRange('quarter', '2027-02-10')).toEqual({ from: '2027-01-01', to: '2027-02-10' });
    expect(presetRange('quarter', '2026-05-01')).toEqual({ from: '2026-04-01', to: '2026-05-01' });
    expect(presetRange('fy', '2027-02-10')).toEqual({ from: '2026-04-01', to: '2027-02-10' });
  });
});
