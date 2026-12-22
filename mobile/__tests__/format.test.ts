import { phoneLabel } from '@/lib/format';

describe('phoneLabel', () => {
  it('says "This phone" only for the phone this app is paired as', () => {
    expect(phoneLabel('phone', 'phone')).toBe('This phone');
    expect(phoneLabel('old-phone', 'phone')).toBe('Phone');
    expect(phoneLabel('phone', 'browser')).toBe('Phone');
    expect(phoneLabel('phone', null)).toBe('Phone');
  });
});
