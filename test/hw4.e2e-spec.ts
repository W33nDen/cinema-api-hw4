import { INestApplication, ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { validationExceptionFactory } from '../src/common/validation/validation-exception.factory';

type Tokens = { accessToken: string; refreshToken: string };
type User = { id: string; email: string; role?: string };
type AuthResponse = Tokens & {
  user?: User;
  access_token?: string;
  refresh_token?: string;
};
type ErrorResponse = { message: string };
type RegistrationResponse = { user?: User; role?: string };
type SwaggerOperation = {
  security?: unknown[];
  responses?: Record<string, unknown>;
};
type SwaggerResponse = {
  components?: { securitySchemes?: Record<string, unknown> };
  paths?: Record<string, Record<string, SwaggerOperation | undefined>>;
};
type IdBody = { id: string };
type Showing = IdBody;
type Booking = IdBody & {
  showingId: string;
  userId?: string;
  seats: { row: number; seat: number }[];
};

const unique = (label: string) =>
  `${label}.${Date.now()}.${Math.random().toString(36).slice(2)}@example.test`;
const password = 'Strong-password-123!';
const futureShowing = () => {
  const date = new Date(Date.now() + 48 * 60 * 60 * 1000);
  date.setUTCMinutes(0, 0, 0);
  return date.toISOString();
};

/**
 * Homework 4 contract tests. These intentionally use a real DataSource and
 * PostgreSQL; no repositories or auth services are mocked.
 */
describe('Homework 4 authentication, authorization and ownership (e2e)', () => {
  let app: INestApplication<App>;
  let database: DataSource;

  async function startApp() {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    const instance = moduleRef.createNestApplication<INestApplication<App>>();
    instance.useLogger(false);
    instance.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        exceptionFactory: validationExceptionFactory,
      }),
    );
    instance.useGlobalFilters(new HttpExceptionFilter());
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Cinema API')
      .setDescription(
        'Розклад сеансів із пагінацією та транзакційне бронювання місць (PostgreSQL + TypeORM)',
      )
      .setVersion('2.0')
      .addBearerAuth()
      .build();
    SwaggerModule.setup('docs', instance, () =>
      SwaggerModule.createDocument(instance, swaggerConfig),
    );
    await instance.init();
    return instance;
  }

  async function clearDatabase() {
    if (!String(database.options.database).endsWith('_test')) {
      throw new Error('Refusing to clear a database not ending in _test');
    }
    const tables = await database.query<{ tablename: string }[]>(
      `SELECT tablename FROM pg_tables
       WHERE schemaname = 'public' AND tablename NOT IN ('migrations', 'typeorm_metadata')`,
    );
    if (!tables.length) return;
    const quoted = tables
      .map(({ tablename }) => `"${tablename.replaceAll('"', '""')}"`)
      .join(', ');
    await database.query(`TRUNCATE TABLE ${quoted} RESTART IDENTITY CASCADE`);
  }

  async function register(
    email = unique('user'),
    role = 'user',
  ): Promise<User> {
    const response = await request(app.getHttpServer())
      .post('/auth/register')
      .send({ email, password, role })
      .expect(201);
    const body = response.body as User & {
      user?: User;
      accessToken?: string;
      refreshToken?: string;
    };
    const user = body.user ?? body;
    expect(user.id).toEqual(expect.any(String));
    expect(user.email).toBe(email);
    expect(body).not.toHaveProperty('accessToken');
    expect(body).not.toHaveProperty('refreshToken');
    return user;
  }

  async function login(email: string, secret = password): Promise<Tokens> {
    const response = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password: secret })
      .expect(200);
    const body = response.body as AuthResponse;
    return {
      accessToken: body.accessToken ?? body.access_token,
      refreshToken: body.refreshToken ?? body.refresh_token,
    };
  }

  async function promote(email: string) {
    const tables = await database.query<
      { table_name: string; column_name: string }[]
    >(
      `SELECT table_name, column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND column_name IN ('email', 'role')`,
    );
    const table = tables.find((row) => row.column_name === 'email')?.table_name;
    if (
      !table ||
      !tables.some(
        (row) => row.table_name === table && row.column_name === 'role',
      )
    ) {
      throw new Error(
        'Cannot promote admin: users table with email and role columns was not found',
      );
    }
    await database.query(
      `UPDATE "${table.replaceAll('"', '""')}" SET "role" = $1 WHERE "email" = $2`,
      ['admin', email],
    );
  }

  async function catalog(adminAccessToken: string): Promise<Showing> {
    const film = await request(app.getHttpServer())
      .post('/films')
      .set('Authorization', `Bearer ${adminAccessToken}`)
      .send({
        title: `HW4 ${Date.now()}`,
        durationMinutes: 90,
        releaseYear: 2020,
      })
      .expect(201);
    const hall = await request(app.getHttpServer())
      .post('/halls')
      .set('Authorization', `Bearer ${adminAccessToken}`)
      .send({ name: `HW4 hall ${Date.now()}`, rows: 2, seatsPerRow: 3 })
      .expect(201);
    const showing = await request(app.getHttpServer())
      .post('/showings')
      .set('Authorization', `Bearer ${adminAccessToken}`)
      .send({
        filmId: (film.body as IdBody).id,
        hallId: (hall.body as IdBody).id,
        startsAt: futureShowing(),
        price: 1000,
      })
      .expect(201);
    return showing.body as Showing;
  }

  beforeAll(async () => {
    app = await startApp();
    database = app.get(DataSource);
    if (!String(database.options.database).endsWith('_test')) {
      throw new Error(
        'Homework 4 e2e tests require a dedicated *_test database',
      );
    }
    await database.runMigrations();
  });
  beforeEach(clearDatabase);
  afterAll(async () => {
    if (database?.isInitialized) await clearDatabase();
    await app?.close();
  });

  it('registers valid users, rejects duplicates/invalid data, ignores role, and exposes no password/hash', async () => {
    const email = unique('register');
    const response = await request(app.getHttpServer())
      .post('/auth/register')
      .send({ email, password, role: 'superadmin' })
      .expect(201);
    expect(response.body).not.toHaveProperty('password');
    expect(JSON.stringify(response.body)).not.toMatch(/password|hash/i);
    const registration = response.body as RegistrationResponse;
    expect(registration.user?.role ?? registration.role).toBe('user');
    await request(app.getHttpServer())
      .post('/auth/register')
      .send({ email, password })
      .expect(409);
    await request(app.getHttpServer())
      .post('/auth/register')
      .send({ email: 'bad', password: 'short' })
      .expect(400);
    await request(app.getHttpServer())
      .post('/auth/register')
      .send({ email: unique('extra'), password, userId: 'attacker' })
      .expect(400);
  });

  it('uses generic login 401 responses and returns access/refresh tokens', async () => {
    const email = unique('login');
    await register(email);
    const result = await login(email);
    expect(result.accessToken).toEqual(expect.any(String));
    expect(result.refreshToken).toEqual(expect.any(String));
    const unknownEmail = (
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'missing@example.test', password })
        .expect(401)
    ).body as ErrorResponse;
    const wrongPassword = (
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password: 'wrong-password-123!' })
        .expect(401)
    ).body as ErrorResponse;
    expect(unknownEmail.message).toBe(wrongPassword.message);
    expect(unknownEmail.message).not.toMatch(/user|email|password.*incorrect/i);
    const malformedEmail = (
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'not-an-email', password })
        .expect(401)
    ).body as ErrorResponse;
    const shortPassword = (
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password: 'short' })
        .expect(401)
    ).body as ErrorResponse;
    expect(malformedEmail.message).toBe(unknownEmail.message);
    expect(shortPassword.message).toBe(unknownEmail.message);
  });

  it('protects me, rejects malformed Bearer values, and returns the authenticated user', async () => {
    const registered = await register();
    const registeredTokens = await login(registered.email);
    await request(app.getHttpServer()).get('/auth/me').expect(401);
    for (const value of [
      'Bearer',
      'Basic abc',
      'Bearer not-a-jwt',
      'Bearer a.b',
    ]) {
      await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', value)
        .expect(401);
    }
    const response = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${registeredTokens.accessToken}`)
      .expect(200);
    expect(response.body).toMatchObject({ email: registered.email });
    expect(JSON.stringify(response.body)).not.toMatch(/password|hash/i);
  });

  it('rotates refresh tokens, rejects replay, and allows exactly one winner for simultaneous refresh', async () => {
    const email = unique('refresh');
    await register(email);
    const registered = await login(email);
    const first = await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken: registered.refreshToken })
      .expect(200);
    const rotated = first.body as AuthResponse;
    const next = rotated.refreshToken ?? rotated.refresh_token;
    expect(next).toEqual(expect.any(String));
    expect(next).not.toBe(registered.refreshToken);
    await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken: registered.refreshToken })
      .expect(401);

    const second = await login(email);
    const results = await Promise.all([
      request(app.getHttpServer())
        .post('/auth/refresh')
        .send({ refreshToken: second.refreshToken }),
      request(app.getHttpServer())
        .post('/auth/refresh')
        .send({ refreshToken: second.refreshToken }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 401]);
  });

  it('logs out only the owning session and returns 404 for another user token', async () => {
    const oneUser = await register(unique('logout-one'));
    const twoUser = await register(unique('logout-two'));
    const one = await login(oneUser.email);
    const two = await login(twoUser.email);
    await request(app.getHttpServer())
      .post('/auth/logout')
      .send({ refreshToken: two.refreshToken })
      .set('Authorization', `Bearer ${one.accessToken}`)
      .expect(404);
    await request(app.getHttpServer())
      .post('/auth/logout')
      .send({ refreshToken: one.refreshToken })
      .set('Authorization', `Bearer ${one.accessToken}`)
      .expect(204);
    await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken: one.refreshToken })
      .expect(401);
  });

  it('keeps catalog GET routes public while requiring admin for writes', async () => {
    await request(app.getHttpServer()).get('/films').expect(200);
    await request(app.getHttpServer()).get('/halls').expect(200);
    await request(app.getHttpServer()).get('/showings').expect(200);
    for (const path of ['/films', '/halls', '/showings']) {
      await request(app.getHttpServer()).post(path).send({}).expect(401);
    }
    const user = await register();
    const userTokens = await login(user.email);
    for (const path of ['/films', '/halls', '/showings']) {
      await request(app.getHttpServer())
        .post(path)
        .set('Authorization', `Bearer ${userTokens.accessToken}`)
        .send({})
        .expect(403);
    }
  });

  it('supports own/other booking permissions, rejects userId injection, and permits admin overrides', async () => {
    const adminEmail = unique('admin');
    await register(adminEmail);
    await promote(adminEmail);
    const adminTokens = await login(adminEmail);
    const firstUser = await register(unique('booking-one'));
    const secondUser = await register(unique('booking-two'));
    const first = { ...firstUser, ...(await login(firstUser.email)) };
    const second = { ...secondUser, ...(await login(secondUser.email)) };
    const showing = await catalog(adminTokens.accessToken);
    await request(app.getHttpServer())
      .post('/showings/00000000-0000-4000-8000-000000000000/bookings')
      .set('Authorization', `Bearer ${first.accessToken}`)
      .send({ seats: [{ row: 1, seat: 1 }] })
      .expect(404);
    const create = (
      token: string,
      seat: number,
      body: object = { seats: [{ row: 1, seat }] },
    ) =>
      request(app.getHttpServer())
        .post(`/showings/${showing.id}/bookings`)
        .set('Authorization', `Bearer ${token}`)
        .send(body);

    await create(first.accessToken, 1, {
      seats: [{ row: 1, seat: 1 }],
      userId: second.id,
    }).expect(400);
    const booking = (await create(first.accessToken, 1).expect(201))
      .body as Booking;
    expect(booking).toMatchObject({ showingId: showing.id });
    await request(app.getHttpServer())
      .get('/bookings')
      .set('Authorization', `Bearer ${first.accessToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/bookings')
      .set('Authorization', `Bearer ${second.accessToken}`)
      .expect(403);
    const own = await request(app.getHttpServer())
      .get('/bookings/my')
      .set('Authorization', `Bearer ${first.accessToken}`)
      .expect(200);
    expect((own.body as Booking[]).map((b) => b.id)).toContain(booking.id);
    expect(
      (
        await request(app.getHttpServer())
          .get('/bookings/my')
          .set('Authorization', `Bearer ${second.accessToken}`)
          .expect(200)
      ).body,
    ).toEqual([]);
    await request(app.getHttpServer())
      .delete(`/bookings/${booking.id}`)
      .set('Authorization', `Bearer ${second.accessToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .delete(`/bookings/${booking.id}`)
      .set('Authorization', `Bearer ${adminTokens.accessToken}`)
      .expect(204);
  });

  it('returns 401 when a valid access token belongs to a deleted booking user', async () => {
    const adminEmail = unique('stale-token-admin');
    await register(adminEmail);
    await promote(adminEmail);
    const adminTokens = await login(adminEmail);
    const showing = await catalog(adminTokens.accessToken);
    const deletedUser = await register();
    const deletedUserTokens = await login(deletedUser.email);
    await database.query('DELETE FROM users WHERE id = $1', [deletedUser.id]);

    const response = await request(app.getHttpServer())
      .post(`/showings/${showing.id}/bookings`)
      .set('Authorization', `Bearer ${deletedUserTokens.accessToken}`)
      .send({ seats: [{ row: 1, seat: 1 }] })
      .expect(401);
    expect(JSON.stringify(response.body)).not.toMatch(
      /FK_bookings_user|23503|SQL/i,
    );
  });

  it('rejects PATCH null and documents Bearer security in Swagger', async () => {
    const adminEmail = unique('patch-admin');
    await register(adminEmail);
    await promote(adminEmail);
    const adminTokens = await login(adminEmail);
    const film = await request(app.getHttpServer())
      .post('/films')
      .set('Authorization', `Bearer ${adminTokens.accessToken}`)
      .send({
        title: `PATCH ${Date.now()}`,
        durationMinutes: 90,
        releaseYear: 2020,
      })
      .expect(201);
    await request(app.getHttpServer())
      .patch(`/films/${(film.body as IdBody).id}`)
      .set('Authorization', `Bearer ${adminTokens.accessToken}`)
      .send({ title: null })
      .expect(400);
    const swagger = (
      await request(app.getHttpServer()).get('/docs-json').expect(200)
    ).body as SwaggerResponse;
    expect(
      swagger.components?.securitySchemes?.bearer ??
        swagger.components?.securitySchemes?.Bearer,
    ).toBeDefined();
    const hasBearerSecurity = (operation?: SwaggerOperation) =>
      operation?.security?.some(
        (item) =>
          typeof item === 'object' &&
          item !== null &&
          Object.hasOwn(item, 'bearer'),
      ) === true;
    const logout = swagger.paths?.['/auth/logout']?.post;
    expect(hasBearerSecurity(swagger.paths?.['/auth/me']?.get)).toBe(true);
    expect(hasBearerSecurity(logout)).toBe(true);
    expect(logout?.responses).toHaveProperty('401');
    expect(logout?.responses).toHaveProperty('404');
    expect(logout?.responses).not.toHaveProperty('403');
    expect(swagger.paths?.['/auth/register']?.post?.responses).toHaveProperty(
      '400',
    );
    expect(
      swagger.paths?.['/showings/{id}/seats']?.get?.security,
    ).toBeUndefined();
    const createBooking = swagger.paths?.['/showings/{id}/bookings']?.post;
    expect(hasBearerSecurity(createBooking)).toBe(true);
    expect(createBooking?.responses).toHaveProperty('400');
    expect(createBooking?.responses).toHaveProperty('404');
  });
});
