import { MigrationInterface, QueryRunner } from "typeorm";

export class RefactorUserSocialMediaToSocialMedia1724000000000
  implements MigrationInterface
{
  name = "RefactorUserSocialMediaToSocialMedia1724000000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'social_media_owner_type_enum') THEN
          CREATE TYPE "social_media_owner_type_enum" AS ENUM ('user', 'company', 'professional');
        END IF;
      END $$;
    `);

    await queryRunner.query(`
      DO $$
      DECLARE
        constraint_rec RECORD;
        index_rec RECORD;
      BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.tables
          WHERE table_schema = 'public' AND table_name = 'user_social_media'
        ) AND NOT EXISTS (
          SELECT 1 FROM information_schema.tables
          WHERE table_schema = 'public' AND table_name = 'social_media'
        ) THEN
          -- Drop foreign keys and unique constraints on user_social_media
          FOR constraint_rec IN
            SELECT con.conname
            FROM pg_constraint con
            JOIN pg_class rel ON rel.oid = con.conrelid
            WHERE rel.relname = 'user_social_media'
              AND con.contype IN ('f', 'u')
          LOOP
            EXECUTE format('ALTER TABLE "user_social_media" DROP CONSTRAINT IF EXISTS %I', constraint_rec.conname);
          END LOOP;

          -- Drop non-primary indexes on user_social_media
          FOR index_rec IN
            SELECT i.relname AS index_name
            FROM pg_index ix
            JOIN pg_class t ON t.oid = ix.indrelid
            JOIN pg_class i ON i.oid = ix.indexrelid
            WHERE t.relname = 'user_social_media'
              AND ix.indisprimary = false
          LOOP
            EXECUTE format('DROP INDEX IF EXISTS %I', index_rec.index_name);
          END LOOP;

          -- Rename table to social_media
          ALTER TABLE "user_social_media" RENAME TO "social_media";

          -- Rename user_id column to owner_id while preserving UUID values
          IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'social_media' AND column_name = 'user_id'
          ) AND NOT EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'social_media' AND column_name = 'owner_id'
          ) THEN
            ALTER TABLE "social_media" RENAME COLUMN "user_id" TO "owner_id";
          END IF;

          -- Add owner_type column and backfill existing rows as 'user'
          IF NOT EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'social_media' AND column_name = 'owner_type'
          ) THEN
            ALTER TABLE "social_media" ADD COLUMN "owner_type" "social_media_owner_type_enum";
            UPDATE "social_media" SET "owner_type" = 'user' WHERE "owner_type" IS NULL;
            ALTER TABLE "social_media" ALTER COLUMN "owner_type" SET NOT NULL;
          END IF;
        ELSIF NOT EXISTS (
          SELECT 1 FROM information_schema.tables
          WHERE table_schema = 'public' AND table_name = 'social_media'
        ) THEN
          IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'social_media_platform_enum') THEN
            CREATE TYPE "social_media_platform_enum" AS ENUM (
              'facebook', 'linkedin', 'telegram', 'x', 'youtube', 'tiktok', 'instagram', 'whatsapp', 'threads'
            );
          END IF;

          CREATE TABLE "social_media" (
            "id" uuid NOT NULL DEFAULT gen_random_uuid(),
            "owner_id" uuid NOT NULL,
            "owner_type" "social_media_owner_type_enum" NOT NULL,
            "platform" "social_media_platform_enum" NOT NULL,
            "link" character varying(255) NOT NULL,
            "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
            "updated_at" TIMESTAMP WITH TIME ZONE,
            "created_by" uuid,
            CONSTRAINT "PK_social_media_id" PRIMARY KEY ("id")
          );
        END IF;
      END $$;
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_social_media_owner_platform"
        ON "social_media" ("owner_id", "owner_type", "platform");
      CREATE INDEX IF NOT EXISTS "IDX_social_media_owner"
        ON "social_media" ("owner_id", "owner_type");
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_social_media_owner_platform";
      DROP INDEX IF EXISTS "IDX_social_media_owner";
    `);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.tables
          WHERE table_schema = 'public' AND table_name = 'social_media'
        ) AND NOT EXISTS (
          SELECT 1 FROM information_schema.tables
          WHERE table_schema = 'public' AND table_name = 'user_social_media'
        ) THEN
          -- Remove non-user records before restoring user_id FK and (user_id, platform) uniqueness
          DELETE FROM "social_media" WHERE "owner_type"::text <> 'user';

          ALTER TABLE "social_media" DROP COLUMN IF EXISTS "owner_type";

          IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'social_media' AND column_name = 'owner_id'
          ) AND NOT EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'social_media' AND column_name = 'user_id'
          ) THEN
            ALTER TABLE "social_media" RENAME COLUMN "owner_id" TO "user_id";
          END IF;

          ALTER TABLE "social_media" RENAME TO "user_social_media";

          CREATE INDEX IF NOT EXISTS "IDX_user_social_media_user_id" ON "user_social_media" ("user_id");
          CREATE UNIQUE INDEX IF NOT EXISTS "IDX_user_social_media_user_platform" ON "user_social_media" ("user_id", "platform");

          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint WHERE conname = 'FK_user_social_media_user'
          ) THEN
            ALTER TABLE "user_social_media"
              ADD CONSTRAINT "FK_user_social_media_user"
              FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
          END IF;
        END IF;
      END $$;
    `);

    await queryRunner.query(`DROP TYPE IF EXISTS "social_media_owner_type_enum";`);
  }
}
