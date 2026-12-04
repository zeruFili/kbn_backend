import { MigrationInterface, QueryRunner } from "typeorm";

export class AddIsActiveToArticle1726000000000 implements MigrationInterface {
  name = "AddIsActiveToArticle1726000000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "article" ADD COLUMN IF NOT EXISTS "is_active" boolean NOT NULL DEFAULT true;`
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_article_is_active" ON "article" ("is_active");`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_article_is_active";`);
    await queryRunner.query(
      `ALTER TABLE "article" DROP COLUMN IF EXISTS "is_active";`
    );
  }
}
