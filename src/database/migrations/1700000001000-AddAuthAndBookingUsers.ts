import { MigrationInterface, QueryRunner } from 'typeorm';
export class AddAuthAndBookingUsers1700000001000 implements MigrationInterface {
  name = 'AddAuthAndBookingUsers1700000001000';
  async up(q: QueryRunner): Promise<void> {
    await q.query(
      `CREATE TABLE "users" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "email" varchar NOT NULL, "password_hash" varchar NOT NULL, "role" varchar NOT NULL DEFAULT 'user', "created_at" timestamptz NOT NULL DEFAULT now(), CONSTRAINT "PK_users_id" PRIMARY KEY ("id"), CONSTRAINT "UQ_users_email" UNIQUE ("email"), CONSTRAINT "CHK_users_role" CHECK ("role" IN ('user','admin'))) `,
    );
    await q.query(
      `CREATE TABLE "refresh_tokens" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "user_id" uuid NOT NULL, "token_hash" varchar(64) NOT NULL, "expires_at" timestamptz NOT NULL, "created_at" timestamptz NOT NULL DEFAULT now(), CONSTRAINT "PK_refresh_tokens_id" PRIMARY KEY ("id"), CONSTRAINT "UQ_refresh_tokens_hash" UNIQUE ("token_hash"), CONSTRAINT "FK_refresh_tokens_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE)`,
    );
    await q.query(`DELETE FROM "bookings"`);
    await q.query(`ALTER TABLE "bookings" ADD "user_id" uuid NOT NULL`);
    await q.query(
      `ALTER TABLE "bookings" ADD CONSTRAINT "FK_bookings_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
    );
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "bookings" DROP CONSTRAINT "FK_bookings_user"`);
    await q.query(`ALTER TABLE "bookings" DROP COLUMN "user_id"`);
    await q.query(`DROP TABLE "refresh_tokens"`);
    await q.query(`DROP TABLE "users"`);
  }
}
