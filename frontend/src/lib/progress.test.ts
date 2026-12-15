import { describe, it, expect } from 'vitest';
import { missionProgress } from './progress';

describe('missionProgress', () => {
    it('should return correct stats for an empty list', () => {
        const result = missionProgress([]);
        expect(result).toEqual({
            total: 0,
            done: 0,
            running: 0,
            blocked: 0,
            percentDone: 0
        });
    });

    it('should return correct stats for all done missions', () => {
        const result = missionProgress([
            { status: 'done' },
            { status: 'done' },
            { status: 'done' }
        ]);
        expect(result).toEqual({
            total: 3,
            done: 3,
            running: 0,
            blocked: 0,
            percentDone: 100
        });
    });

    it('should return correct stats for mixed statuses', () => {
        const result = missionProgress([
            { status: 'done' },
            { status: 'running' },
            { status: 'blocked' }
        ]);
        expect(result).toEqual({
            total: 3,
            done: 1,
            running: 1,
            blocked: 1,
            percentDone: 33
        });
    });

    it('should return correct stats for two departments', () => {
        const result = missionProgress([
            { status: 'done', department: 'A' },
            { status: 'running', department: 'A' },
            { status: 'blocked', department: 'B' },
            { status: 'done', department: 'B' }
        ]);
        expect(result).toEqual({
            total: 4,
            done: 2,
            running: 1,
            blocked: 1,
            percentDone: 50,
            A: {
                total: 2,
                done: 1,
                running: 1,
                blocked: 0,
                percentDone: 50
            },
            B: {
                total: 2,
                done: 1,
                running: 0,
                blocked: 1,
                percentDone: 50
            }
        });
    });
});
