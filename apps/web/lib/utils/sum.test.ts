import { describe, it, expect } from 'vitest';
import { sum } from './sum';

describe('Sum Function', () => {
    it('should add two numbers', () => {
        expect(sum(10, 20)).toBe(30);
    });

    it('should handle zero', () => {
        expect(sum(10, 0)).toBe(10);
    });
});