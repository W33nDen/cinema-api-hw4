import 'dotenv/config';
import bcrypt from 'bcrypt';
import dataSource from './database/data-source';

const ids = {
  film1: '11111111-1111-4111-8111-111111111111',
  film2: '22222222-2222-4222-8222-222222222222',
  hall1: '33333333-3333-4333-8333-333333333333',
  hall2: '44444444-4444-4444-8444-444444444444',
  showing1: '55555555-5555-4555-8555-555555555555',
  showing2: '66666666-6666-4666-8666-666666666666',
  showing3: '77777777-7777-4777-8777-777777777777',
  showing4: '88888888-8888-4888-8888-888888888888',
  booking: '99999999-9999-4999-8999-999999999999',
  bookingSeat: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
};

const ADMIN_EMAIL = process.env.ADMIN_EMAIL?.trim().toLowerCase();
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;

function futureDateUtc(
  daysFromToday: number,
  hour: number,
  minute: number,
): string {
  const now = new Date();
  return new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate() + daysFromToday,
      hour,
      minute,
    ),
  ).toISOString();
}

async function tableHasColumn(
  tableName: string,
  columnName: string,
): Promise<boolean> {
  const rows = await dataSource.query<{ one: number }[]>(
    `SELECT 1 FROM information_schema.columns
     WHERE table_schema = current_schema() AND table_name = $1 AND column_name = $2`,
    [tableName, columnName],
  );
  return rows.length > 0;
}

async function seed(): Promise<void> {
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    throw new Error(
      'ADMIN_EMAIL and ADMIN_PASSWORD are required to run the seed',
    );
  }

  await dataSource.initialize();
  try {
    const hasUsers = await tableHasColumn('users', 'email');
    const hasPasswordHash = await tableHasColumn('users', 'password_hash');
    const hasRole = await tableHasColumn('users', 'role');
    const hasBookingOwner = await tableHasColumn('bookings', 'user_id');
    if (!hasUsers || !hasPasswordHash || !hasRole || !hasBookingOwner) {
      throw new Error(
        'HW4 auth migration is required before seeding (users.email/password_hash/role and bookings.user_id)',
      );
    }

    const passwordHash = await bcrypt.hash(ADMIN_PASSWORD, 12);
    await dataSource.transaction(async (manager) => {
      await manager.query(
        `INSERT INTO films (id, title, duration_minutes, release_year) VALUES
          ($1, 'The Matrix', 136, 1999),
          ($2, 'Spirited Away', 125, 2001)
         ON CONFLICT (id) DO NOTHING`,
        [ids.film1, ids.film2],
      );
      await manager.query(
        `INSERT INTO halls (id, name, rows, seats_per_row) VALUES
          ($1, 'Red Hall', 10, 12),
          ($2, 'Blue Hall', 8, 10)
         ON CONFLICT (id) DO NOTHING`,
        [ids.hall1, ids.hall2],
      );

      const showingDates = [
        futureDateUtc(1, 18, 0),
        futureDateUtc(2, 19, 30),
        futureDateUtc(3, 16, 0),
        futureDateUtc(4, 20, 0),
      ];
      await manager.query(
        `INSERT INTO showings (id, film_id, hall_id, starts_at, price) VALUES
          ($1, $5, $7, $9, 12000),
          ($2, $6, $8, $10, 14000),
          ($3, $5, $7, $11, 12000),
          ($4, $6, $8, $12, 14000)
         ON CONFLICT (id) DO NOTHING`,
        [
          ids.showing1,
          ids.showing2,
          ids.showing3,
          ids.showing4,
          ids.film1,
          ids.film2,
          ids.hall1,
          ids.hall2,
          ...showingDates,
        ],
      );

      const userRows = await manager.query<{ id: string }[]>(
        `INSERT INTO users (email, password_hash, role)
         VALUES ($1, $2, 'admin')
         ON CONFLICT (email) DO UPDATE
         SET role = 'admin', password_hash = EXCLUDED.password_hash
         RETURNING id`,
        [ADMIN_EMAIL, passwordHash],
      );
      const adminId = userRows[0]?.id;
      if (!adminId) throw new Error('Admin user was not returned after upsert');

      await manager.query(
        `INSERT INTO bookings (id, user_id, showing_id, total_price)
         VALUES ($1, $2, $3, 12000)
         ON CONFLICT (id) DO NOTHING`,
        [ids.booking, adminId, ids.showing1],
      );
      await manager.query(
        `INSERT INTO booking_seats (id, booking_id, showing_id, "row", seat)
         VALUES ($1, $2, $3, 1, 1)
         ON CONFLICT (id) DO NOTHING`,
        [ids.bookingSeat, ids.booking, ids.showing1],
      );
    });

    console.log(`Seed complete; admin account ensured for ${ADMIN_EMAIL}`);
  } finally {
    await dataSource.destroy();
  }
}

seed().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
