import { MigrationInterface, QueryRunner } from "typeorm";

export class CreateProfessionalProfile1723000000000
  implements MigrationInterface
{
  name = "CreateProfessionalProfile1723000000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'professional_profile_status_enum') THEN
          CREATE TYPE "professional_profile_status_enum" AS ENUM ('pending', 'active', 'approved', 'rejected', 'suspended');
        END IF;
      END $$;
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "professional_profile" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "category_id" uuid NOT NULL,
        "professional_title" character varying(150) NOT NULL,
        "description" text,
        "years_of_experience" integer,
        "educational_background" text[],
        "license_document_url" text,
        "profile_image_url" text,
        "phone_number" character varying(30),
        "email" character varying(255),
        "website" character varying(255),
        "location" character varying(255),
        "address" text,
        "status" "professional_profile_status_enum" NOT NULL DEFAULT 'active',
        "is_featured" boolean NOT NULL DEFAULT false,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
        "updated_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_professional_profile_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_professional_profile_user_id" UNIQUE ("user_id"),
        CONSTRAINT "FK_professional_profile_user" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT "FK_professional_profile_category" FOREIGN KEY ("category_id") REFERENCES "category"("id") ON DELETE RESTRICT ON UPDATE CASCADE
      );
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_professional_profile_user_id" ON "professional_profile" ("user_id");
      CREATE INDEX IF NOT EXISTS "IDX_professional_profile_category_id" ON "professional_profile" ("category_id");
      CREATE INDEX IF NOT EXISTS "IDX_professional_profile_status" ON "professional_profile" ("status");
      CREATE INDEX IF NOT EXISTS "IDX_professional_profile_is_featured" ON "professional_profile" ("is_featured");
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_professional_profile_is_featured";
      DROP INDEX IF EXISTS "IDX_professional_profile_status";
      DROP INDEX IF EXISTS "IDX_professional_profile_category_id";
      DROP INDEX IF EXISTS "IDX_professional_profile_user_id";
    `);
    await queryRunner.query(`DROP TABLE IF EXISTS "professional_profile" CASCADE;`);
    await queryRunner.query(`DROP TYPE IF EXISTS "professional_profile_status_enum";`);
  }
}
