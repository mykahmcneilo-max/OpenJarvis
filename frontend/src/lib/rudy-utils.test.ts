import { describe, it, expect } from 'vitest';
import { formatPowerOutput } from './rudy-utils';

describe('formatPowerOutput', () => {
    it('should format within the safe range', () => {
        expect(formatPowerOutput(1234.567)).toBe('kWh 1234.57');
    });

    it('should clamp to the minimum value', () => {
        expect(formatPowerOutput(-100)).toBe('kWh 0.00');
    });

    it('should clamp to the maximum value', () => {
        expect(formatPowerOutput(10001)).toBe('kWh 10000.00');
    });

    it('should format the exact minimum value', () => {
        expect(formatPowerOutput(0)).toBe('kWh 0.00');
    });

    it('should format the exact maximum value', () => {
        expect(formatPowerOutput(10000)).toBe('kWh 10000.00');
    });
});
