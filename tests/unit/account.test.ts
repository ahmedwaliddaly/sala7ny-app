import { describe, expect, it } from 'vitest';
import { profileChanges } from '../../src/lib/logic';

const ahmed = { full_name: 'Ahmed Bahy', phone: '02 0000 1001' }; // demo phone: not a mobile

describe('saving the account page', () => {
  it('sends only the fields that changed', () => {
    expect(profileChanges(ahmed, 'Ahmed B', ahmed.phone)).toEqual({ full_name: 'Ahmed B' });
    expect(profileChanges(ahmed, ahmed.full_name, '010 1234 5678')).toEqual({ phone: '01012345678' });
    expect(profileChanges(ahmed, 'Ahmed B', '010 1234 5678')).toEqual({ full_name: 'Ahmed B', phone: '01012345678' });
  });
  it('sends nothing when only spaces were added', () => {
    expect(profileChanges(ahmed, ' Ahmed Bahy ', ' 02 0000 1001 ')).toEqual({});
  });
  it('accepts the demo phone when it is untouched', () => {
    expect(() => profileChanges(ahmed, 'Ahmed B', '02 0000 1001')).not.toThrow();
  });
  it('rejects a new phone that is not an Egyptian mobile, and removing the phone', () => {
    for (const bad of ['123', '02 0000 1002', '']) expect(() => profileChanges(ahmed, 'Ahmed B', bad)).toThrow('Egyptian mobile');
  });
  it('rejects a blank name', () => {
    expect(() => profileChanges(ahmed, '  ', ahmed.phone)).toThrow('Enter a name');
  });
  it('lets an account without a phone change its name', () => {
    expect(profileChanges({ full_name: 'Mona', phone: null }, 'Mona A', '')).toEqual({ full_name: 'Mona A' });
  });
});
