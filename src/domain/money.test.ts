import { describe, it, expect } from 'vitest';
import { parseCents, formatCents } from './money';

describe('money helpers', () => {
  it('parses valid currency strings to exact integer cents without float drift', () => {
    expect(parseCents('19.99')).toBe(1999);
    expect(parseCents('$1,234.56')).toBe(123456);
    expect(parseCents('0.10')).toBe(10);
    expect(parseCents('0.20')).toBe(20);
    expect(parseCents('0.1')).toBe(10);
    expect(parseCents('42')).toBe(4200);
    expect(parseCents('0')).toBe(0);
    expect(parseCents('  9.5  ')).toBe(950);
  });

  it('rejects malformed or negative strings', () => {
    expect(parseCents('')).toBeNull();
    expect(parseCents('   ')).toBeNull();
    expect(parseCents('abc')).toBeNull();
    expect(parseCents('-5.00')).toBeNull();
    expect(parseCents('12.345')).toBeNull();
    expect(parseCents('12.3.4')).toBeNull();
  });

  it('formats positive and negative cents cleanly', () => {
    expect(formatCents(1999, 'USD')).toBe('$19.99');
    expect(formatCents(-50000, 'USD')).toBe('-$500.00');
    expect(formatCents(0, 'USD')).toBe('$0.00');
  });
});
