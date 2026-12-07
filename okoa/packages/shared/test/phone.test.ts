import { describe, expect, it } from 'vitest';
import { formatPhone, maskPhone, normalizePhone } from '../src/phone';

describe('normalizePhone', () => {
  it.each([
    ['0772 123 456', '+256772123456'],
    ['772123456', '+256772123456'],
    ['256772123456', '+256772123456'],
    ['+256 772-123-456', '+256772123456'],
    ['00256772123456', '+256772123456'],
  ])('normalises %s', (input, expected) => {
    expect(normalizePhone(input)).toBe(expected);
  });

  it('uses the supplied dial code for local numbers', () => {
    expect(normalizePhone('0712 345678', '254')).toBe('+254712345678');
  });

  it('rejects numbers with the wrong length for Uganda', () => {
    expect(normalizePhone('07721234')).toBeNull();
    expect(normalizePhone('+2567721234567')).toBeNull();
    expect(normalizePhone('hello')).toBeNull();
  });
});

describe('formatting', () => {
  it('groups digits for display', () => {
    expect(formatPhone('+256772123456')).toBe('+256 772 123 456');
  });

  it('masks the middle of a number', () => {
    expect(maskPhone('+256772123456')).toBe('+256772•••456');
  });
});
