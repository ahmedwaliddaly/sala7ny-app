import { describe, expect, it } from 'vitest';
import { cleanNumber, coordinateToSave, minutesToSave, mobileToSave, normalizeMobile, numberToSave, phoneToSave, readNumber } from '../../src/lib/logic';

describe('typing numbers', () => {
  it('shows Western digits and drops spaces and separators', () => {
    expect(cleanNumber('٦٨٬٤٠٠')).toBe('68400');
    expect(cleanNumber('۶۸,۴۰۰')).toBe('68400');
    expect(cleanNumber(' 68 400 ')).toBe('68400');
  });
  it('keeps what it cannot read, so the person sees it', () => expect(cleanNumber('68k')).toBe('68k'));
});

describe('phones', () => {
  it('reads Arabic, Persian and spaced numbers as the same mobile', () => {
    for (const s of ['01012345678', '٠١٠١٢٣٤٥٦٧٨', '۰۱۰۱۲۳۴۵۶۷۸', '010 1234 5678', '٠١٠ ١٢٣٤ ٥٦٧٨', '+٢٠ ١٠ ١٢٣٤ ٥٦٧٨'])
      expect(normalizeMobile(s), s).toBe('01012345678');
  });
  it('refuses a mobile it cannot read', () => {
    for (const s of ['٠١٠١٢٣', 'my phone', '0101234567x']) expect(() => mobileToSave(s), s).toThrow('Egyptian mobile');
  });
  it('reads a center phone, keeps it when untouched, and refuses text', () => {
    expect(phoneToSave('٠٢ ٢٧٣٥ ٠٠٠٠')).toMatch(/^02 ?2735 ?0000$/);
    expect(phoneToSave('02 0000 2001', '02 0000 2001')).toBe('02 0000 2001');
    expect(() => phoneToSave('call us')).toThrow('Enter the phone number using digits');
  });
});

describe('mileage and prices', () => {
  it('reads every accepted way of writing the number', () => {
    for (const s of ['68400', '٦٨٤٠٠', '۶۸۴۰۰', '68,400', '68 400', '٦٨٬٤٠٠', '٦٨،٤٠٠', ' ٦٨ ٤٠٠ ']) expect(numberToSave(s), s).toBe(68400);
    expect(numberToSave('0')).toBe(0);
  });
  it('is empty, not 0, when nothing was typed', () => {
    expect(numberToSave('')).toBeNull();
    expect(numberToSave('  ')).toBeNull();
  });
  it('never saves a number it cannot read', () => {
    for (const s of ['68k', 'abc', '12.5', '١٢٫٥', '-5', '1e3', '99999999999999999999']) {
      expect(readNumber(s), s).toBeNull();
      expect(() => numberToSave(s), s).toThrow('Enter a whole number, like 68400');
    }
  });
  it('reads durations and map coordinates', () => {
    expect(minutesToSave('٩٠')).toBe(90);
    expect(coordinateToSave('٣٠٫٠٥٦١')).toBe(30.0561);
    expect(() => coordinateToSave('north')).toThrow('Enter a number like 30.0561');
  });
});
