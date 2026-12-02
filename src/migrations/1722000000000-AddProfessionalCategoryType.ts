import { MigrationInterface, QueryRunner } from "typeorm";

export class AddProfessionalCategoryType1722000000000
  implements MigrationInterface
{
  name = "AddProfessionalCategoryType1722000000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    const enumResult: Array<{ typname: string }> = await queryRunner.query(`
      SELECT t.typname
      FROM pg_type t
      JOIN pg_attribute a ON a.atttypid = t.oid
      JOIN pg_class c ON c.oid = a.attrelid
      WHERE c.relname = 'category'
        AND a.attname = 'type'
        AND t.typtype = 'e'
      LIMIT 1;
    `);

    if (enumResult.length > 0 && enumResult[0].typname) {
      const enumName = enumResult[0].typname.replace(/"/g, "");
      await queryRunner.query(
        `ALTER TYPE "${enumName}" ADD VALUE IF NOT EXISTS 'professional';`
      );
    } else {
      await queryRunner.query(`
        DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'category_type_enum') THEN
            CREATE TYPE "category_type_enum" AS ENUM ('company', 'professional');
          ELSE
            ALTER TYPE "category_type_enum" ADD VALUE IF NOT EXISTS 'professional';
          END IF;
        END $$;
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const enumResult: Array<{ typname: string }> = await queryRunner.query(`
      SELECT t.typname
      FROM pg_type t
      JOIN pg_attribute a ON a.atttypid = t.oid
      JOIN pg_class c ON c.oid = a.attrelid
      WHERE c.relname = 'category'
        AND a.attname = 'type'
        AND t.typtype = 'e'
      LIMIT 1;
    `);

    if (enumResult.length === 0 || !enumResult[0].typname) {
      return;
    }

    const enumName = enumResult[0].typname.replace(/"/g, "");
    const labelsResult: Array<{ enumlabel: string }> = await queryRunner.query(
      `
      SELECT e.enumlabel
      FROM pg_enum e
      JOIN pg_type t ON t.oid = e.enumtypid
      WHERE t.typname = $1
      ORDER BY e.enumsortorder ASC;
    `,
      [enumName]
    );

    const hasProfessional = labelsResult.some(
      (r) => r.enumlabel === "professional"
    );
    if (!hasProfessional) {
      return;
    }

    const remainingLabels = labelsResult
      .map((r) => r.enumlabel)
      .filter((label) => label !== "professional");

    if (remainingLabels.length === 0) {
      remainingLabels.push("company");
    }

    const formattedLabels = remainingLabels
      .map((l) => `'${l.replace(/'/g, "''")}'`)
      .join(", ");
    const tempEnumName = `${enumName}_old_revert`;

    await queryRunner.query(
      `DELETE FROM "category" WHERE "type"::text = 'professional';`
    );
    await queryRunner.query(
      `ALTER TABLE "category" ALTER COLUMN "type" DROP DEFAULT;`
    );
    await queryRunner.query(
      `ALTER TYPE "${enumName}" RENAME TO "${tempEnumName}";`
    );
    await queryRunner.query(
      `CREATE TYPE "${enumName}" AS ENUM (${formattedLabels});`
    );
    await queryRunner.query(
      `ALTER TABLE "category" ALTER COLUMN "type" TYPE "${enumName}" USING "type"::text::"${enumName}";`
    );
    await queryRunner.query(
      `ALTER TABLE "category" ALTER COLUMN "type" SET DEFAULT 'company';`
    );
    await queryRunner.query(`DROP TYPE IF EXISTS "${tempEnumName}";`);
  }
}
