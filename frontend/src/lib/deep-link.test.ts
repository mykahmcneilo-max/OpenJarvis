import { describe, it, expect } from 'vitest';
import { parseDeepLink } from './deep-link';

describe('parseDeepLink', () => {
  it('should parse a valid research deep link', () => {
    const url = 'openjarvis://research/abc123';
    const result = parseDeepLink(url);
    expect(result).toEqual({ type: 'research', id: 'abc123' });
  });

  it('should parse a valid connector deep link', () => {
    const url = 'openjarvis://connector/gmail';
    const result = parseDeepLink(url);
    expect(result).toEqual({ type: 'connector', id: 'gmail' });
  });

  it('should return null for an invalid scheme', () => {
    const url = 'https://example.com';
    const result = parseDeepLink(url);
    expect(result).toBeNull();
  });

  it('should return null for an empty input', () => {
    const url = '';
    const result = parseDeepLink(url);
    expect(result).toBeNull();
  });

  it('should handle a double-slash path', () => {
    const url = 'openjarvis://research//abc123';
    const result = parseDeepLink(url);
    expect(result).toEqual({ type: 'research', id: 'abc123' });
  });

  it('should handle a path with only one segment', () => {
    const url = 'openjarvis://research/';
    const result = parseDeepLink(url);
    expect(result).toBeNull();
  });
});
