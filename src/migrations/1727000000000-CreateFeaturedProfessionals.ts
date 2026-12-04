import { MigrationInterface, QueryRunner } from "typeorm";

export class CreateFeaturedProfessionals1727000000000 implements MigrationInterface {
  name = "CreateFeaturedProfessionals1727000000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "featured_professionals" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "professional_id" uuid NOT NULL,
        "display_order" integer NOT NULL DEFAULT 1,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
        "updated_at" TIMESTAMP WITH TIME ZONE DEFAULT now(),
        CONSTRAINT "PK_featured_professionals_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_featured_professionals_professional_id"
          FOREIGN KEY ("professional_id")
          REFERENCES "professional_profile"("id")
          ON DELETE CASCADE
      );
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_featured_professional_professional_id"
      ON "featured_professionals" ("professional_id");
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_featured_professional_professional_id";`
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "featured_professionals";`);
  }
}
