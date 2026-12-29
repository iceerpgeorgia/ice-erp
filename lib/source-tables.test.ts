import { prisma } from '@/lib/prisma';
import { getSourceTables } from './source-tables';

jest.mock('@/lib/prisma', () => ({ prisma: { $queryRawUnsafe: jest.fn() } }));

const query = prisma.$queryRawUnsafe as jest.Mock;

describe('getSourceTables', () => {
  let error: jest.SpyInstance;
  beforeEach(() => {
    error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => error.mockRestore());

  it('leaves out an account whose table does not exist and logs it', async () => {
    query.mockResolvedValue([
      { raw_table_name: 'GE21_BOG_GEL', table_exists: true },
      { raw_table_name: 'GE91_BOG_GEL', table_exists: false },
    ]);
    await expect(getSourceTables()).resolves.toEqual(['GE21_BOG_GEL']);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('GE91_BOG_GEL'));
  });

  it('rejects an unsafe table name', async () => {
    query.mockResolvedValue([{ raw_table_name: 'x"; DROP TABLE y', table_exists: true }]);
    await expect(getSourceTables()).resolves.toEqual([]);
  });
});
