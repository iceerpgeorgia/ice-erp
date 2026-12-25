jest.mock('@/lib/prisma', () => ({ prisma: { $queryRawUnsafe: jest.fn() } }));

import { prisma } from '@/lib/prisma';
import { findMissingPhone, isPhoneMissing } from './phone-required';

const row = { id: BigInt(7), name: 'გიორგი', phone: null, entity_name: 'ფიზ. პირი', is_natural_person: true, is_income: false };
const answer = (rows: unknown[]) => (prisma.$queryRawUnsafe as jest.Mock).mockResolvedValueOnce(rows);

describe('phone required before a payment', () => {
  it('is missing only for a cost payment to a natural person without a phone', () => {
    expect(isPhoneMissing(row)).toBe(true);
    expect(isPhoneMissing({ ...row, phone: '  ' })).toBe(true);
    expect(isPhoneMissing({ ...row, phone: '555123456' })).toBe(false);
    expect(isPhoneMissing({ ...row, is_natural_person: false })).toBe(false);
    expect(isPhoneMissing({ ...row, is_natural_person: null })).toBe(false);
    expect(isPhoneMissing({ ...row, is_income: true })).toBe(false);
  });

  it('answers with the counteragent to ask the phone for', async () => {
    answer([row]);
    expect(await findMissingPhone('a', 'b')).toMatchObject({
      code: 'COUNTERAGENT_PHONE_REQUIRED',
      counteragent: { counteragentRowId: 7, name: 'გიორგი', entityName: 'ფიზ. პირი' },
    });
  });

  it('lets the payment through otherwise', async () => {
    answer([{ ...row, phone: '555123456' }]);
    expect(await findMissingPhone('a', 'b')).toBeNull();
    answer([]);
    expect(await findMissingPhone('a', 'b')).toBeNull();
  });
});
