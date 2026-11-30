import { describe, expect, it } from 'vitest';
import {
  displayName,
  parseAddressInput,
  parseProfile,
  parseReviewInput,
  validatePassword,
} from '../../src/accountRules';

describe('validatePassword', () => {
  it('accepts 8 characters or more, up to 72 bytes', () => {
    expect(validatePassword('password1')).toBeNull();
    expect(validatePassword('a'.repeat(72))).toBeNull();
  });

  it('rejects short, long and non-string values', () => {
    expect(validatePassword('short')).toMatch(/at least 8/);
    expect(validatePassword('a'.repeat(73))).toMatch(/72 bytes/);
    expect(validatePassword('ب'.repeat(37))).toMatch(/72 bytes/); // 74 بايت
    expect(validatePassword(undefined)).not.toBeNull();
    expect(validatePassword(12345678)).not.toBeNull();
  });
});

describe('parseProfile', () => {
  it('trims and accepts valid values', () => {
    expect(parseProfile({ name: '  Dana Hamdan ', phone: ' 0568 336 420 ' })).toEqual({
      data: { name: 'Dana Hamdan', phone: '0568 336 420' },
      errors: [],
    });
    expect(parseProfile({ phone: '+970 56 833 6420' }).errors).toEqual([]);
  });

  it('clears the phone with an empty value or null', () => {
    expect(parseProfile({ phone: '' }).data).toEqual({ phone: null });
    expect(parseProfile({ phone: null }).data).toEqual({ phone: null });
  });

  it('rejects bad values and empty updates, and ignores other fields', () => {
    for (const body of [{ name: '' }, { name: 'x'.repeat(101) }, { phone: 'abc' }, { phone: '12' }, {}, null]) {
      expect(parseProfile(body).errors.length, JSON.stringify(body)).toBeGreaterThan(0);
    }
    expect(parseProfile({ name: 'A', email: 'x@y.com', role: 'admin' }).data).toEqual({ name: 'A' });
  });
});

describe('parseAddressInput', () => {
  it('needs a label and an address when creating', () => {
    expect(parseAddressInput({ label: 'Home', address: 'Rafidia St 12' }, true).errors).toEqual([]);
    expect(parseAddressInput({}, true).errors).toHaveLength(2);
  });

  it('rejects bad values', () => {
    const bad = [
      { label: '', address: 'Rafidia St 12' },
      { label: 'x'.repeat(41), address: 'Rafidia St 12' },
      { label: 'Home', address: 'abc' },
      { label: 'Home', address: 'x'.repeat(201) },
      { label: 'Home', address: 'Rafidia St 12', isDefault: 'yes' },
    ];
    for (const body of bad) expect(parseAddressInput(body, true).errors.length, JSON.stringify(body)).toBeGreaterThan(0);
  });

  it('allows partial updates but not empty ones', () => {
    expect(parseAddressInput({ isDefault: true }, false).data).toEqual({ isDefault: true });
    expect(parseAddressInput({}, false).errors).toEqual(['nothing to update']);
  });
});

describe('parseReviewInput', () => {
  it('accepts ratings 1 to 5 with an optional comment', () => {
    expect(parseReviewInput({ rating: 5 }, true)).toEqual({ data: { rating: 5 }, errors: [] });
    expect(parseReviewInput({ rating: 3, comment: '  nice  ' }, true).data).toEqual({ rating: 3, comment: 'nice' });
  });

  it('rejects bad ratings and comments', () => {
    for (const body of [{}, { rating: 0 }, { rating: 6 }, { rating: 3.5 }, { rating: '5' }, { rating: 4, comment: 'x'.repeat(1001) }, { rating: 4, comment: 5 }]) {
      expect(parseReviewInput(body, true).errors.length, JSON.stringify(body)).toBeGreaterThan(0);
    }
  });

  it('allows editing only the comment', () => {
    expect(parseReviewInput({ comment: 'updated' }, false).data).toEqual({ comment: 'updated' });
    expect(parseReviewInput({}, false).errors).toEqual(['nothing to update']);
  });
});

describe('displayName', () => {
  it('shortens the last name to an initial', () => {
    expect(displayName('Lina Haddad')).toBe('Lina H.');
    expect(displayName('  Omar   Al Khalil ')).toBe('Omar K.');
    expect(displayName('دانا حمدان')).toBe('دانا ح.');
    expect(displayName('Madonna')).toBe('Madonna');
    expect(displayName('   ')).toBe('Customer');
  });
});