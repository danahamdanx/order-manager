// bcrypt بيقطع كلمة السر بعد 72 بايت بدون ما يحكي. فبنرفض الأطول بدل ما نخدع المستخدم
export function validatePassword(value: unknown): string | null {
  if (typeof value !== 'string' || value.length < 8) return 'password must be at least 8 characters';
  if (Buffer.byteLength(value, 'utf8') > 72) return 'password is too long (72 bytes at most)';
  return null;
}

const PHONE = /^\+?[0-9][0-9\s().-]{5,19}$/;

export interface ProfileInput {
  name?: string;
  phone?: string | null;
}

export function parseProfile(body: unknown): { data: ProfileInput; errors: string[] } {
  const b = (body ?? {}) as Record<string, unknown>;
  const data: ProfileInput = {};
  const errors: string[] = [];

  if (b.name !== undefined) {
    const name = typeof b.name === 'string' ? b.name.trim() : '';
    if (!name || name.length > 100) errors.push('name is required (up to 100 characters)');
    else data.name = name;
  }
  if (b.phone !== undefined) {
    if (b.phone === null || (typeof b.phone === 'string' && b.phone.trim() === '')) data.phone = null;
    else if (typeof b.phone === 'string' && PHONE.test(b.phone.trim())) data.phone = b.phone.trim();
    else errors.push('phone must be a valid phone number');
  }
  if (errors.length === 0 && Object.keys(data).length === 0) errors.push('nothing to update');
  return { data, errors };
}

export interface AddressInput {
  label?: string;
  address?: string;
  isDefault?: boolean;
}

export function parseAddressInput(body: unknown, requireAll: boolean): { data: AddressInput; errors: string[] } {
  const b = (body ?? {}) as Record<string, unknown>;
  const data: AddressInput = {};
  const errors: string[] = [];

  if (requireAll || b.label !== undefined) {
    const label = typeof b.label === 'string' ? b.label.trim() : '';
    if (!label || label.length > 40) errors.push('label is required (up to 40 characters)');
    else data.label = label;
  }
  if (requireAll || b.address !== undefined) {
    const address = typeof b.address === 'string' ? b.address.trim() : '';
    if (address.length < 5 || address.length > 200) errors.push('address must be 5 to 200 characters');
    else data.address = address;
  }
  if (b.isDefault !== undefined) {
    if (typeof b.isDefault !== 'boolean') errors.push('isDefault must be true or false');
    else data.isDefault = b.isDefault;
  }
  if (!requireAll && errors.length === 0 && Object.keys(data).length === 0) errors.push('nothing to update');
  return { data, errors };
}

export interface ReviewInput {
  rating?: number;
  comment?: string;
}

export function parseReviewInput(body: unknown, requireRating: boolean): { data: ReviewInput; errors: string[] } {
  const b = (body ?? {}) as Record<string, unknown>;
  const data: ReviewInput = {};
  const errors: string[] = [];

  if (requireRating || b.rating !== undefined) {
    const rating = b.rating;
    if (typeof rating !== 'number' || !Number.isInteger(rating) || rating < 1 || rating > 5) {
      errors.push('rating must be a whole number from 1 to 5');
    } else data.rating = rating;
  }
  if (b.comment !== undefined) {
    const comment = typeof b.comment === 'string' ? b.comment.trim() : null;
    if (comment === null || comment.length > 1000) errors.push('comment must be text of up to 1000 characters');
    else data.comment = comment;
  }
  if (!requireRating && errors.length === 0 && Object.keys(data).length === 0) errors.push('nothing to update');
  return { data, errors };
}

// "Lina Haddad" يصير "Lina H." (بنحمي خصوصية المراجعين)
export function displayName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Customer';
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${Array.from(parts[parts.length - 1])[0].toUpperCase()}.`;
}