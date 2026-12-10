import { seed } from '../../prisma/seed';
import { cleanDb } from '../helpers';
import { prisma } from '@/config';
import { init, close } from '@/app';

beforeAll(async () => {
  await init();
});

beforeEach(async () => {
  await cleanDb();
});

afterAll(async () => {
  await cleanDb();
  await close();
});

describe('Prisma seed idempotency', () => {
  it('should create seeded users and related records on an empty database', async () => {
    await seed(prisma);

    const users = await prisma.user.findMany({
      orderBy: { email: 'asc' },
    });

    expect(users.map((u) => u.email)).toEqual(['user1@example.com', 'user2@example.com', 'user@test.com']);
  });

  it('should not fail or duplicate records when executed more than once', async () => {
    await seed(prisma);

    const firstRunCounts = {
      users: await prisma.user.count(),
      sessions: await prisma.session.count(),
      transactions: await prisma.transaction.count(),
      debts: await prisma.debt.count(),
      credits: await prisma.credit.count(),
    };

    await expect(seed(prisma)).resolves.toBeUndefined();

    const secondRunCounts = {
      users: await prisma.user.count(),
      sessions: await prisma.session.count(),
      transactions: await prisma.transaction.count(),
      debts: await prisma.debt.count(),
      credits: await prisma.credit.count(),
    };

    expect(secondRunCounts).toEqual(firstRunCounts);
  });
});
