import { MigrationInterface, QueryRunner } from "typeorm";

export class SetDefaultProfessionalStatusActive1725000000000
  implements MigrationInterface
{
  name = "SetDefaultProfessionalStatusActive1725000000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    const enumResult: Array<{ typname: string }> = await queryRunner.query(`
      SELECT t.typname
      FROM pg_type t
      JOIN pg_attribute a ON a.atttypid = t.oid
      JOIN pg_class c ON c.oid = a.attrelid
      WHERE c.relname = 'professional_profile'
        AND a.attname = 'status'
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

    const existingLabels = labelsResult.map((r) => r.enumlabel);

    if (!existingLabels.includes("active")) {
      const nextLabels = Array.from(
        new Set(["pending", "active", ...existingLabels])
      );
      const formattedLabels = nextLabels
        .map((l) => `'${l.replace(/'/g, "''")}'`)
        .join(", ");
      const tempEnumName = `${enumName}_old_status`;

      await queryRunner.query(
        `ALTER TABLE "professional_profile" ALTER COLUMN "status" DROP DEFAULT;`
      );
      await queryRunner.query(
        `ALTER TYPE "${enumName}" RENAME TO "${tempEnumName}";`
      );
      await queryRunner.query(
        `CREATE TYPE "${enumName}" AS ENUM (${formattedLabels});`
      );
      await queryRunner.query(
        `ALTER TABLE "professional_profile" ALTER COLUMN "status" TYPE "${enumName}" USING "status"::text::"${enumName}";`
      );
      await queryRunner.query(`DROP TYPE IF EXISTS "${tempEnumName}";`);
    }

    await queryRunner.query(
      `ALTER TABLE "professional_profile" ALTER COLUMN "status" SET DEFAULT 'active';`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "professional_profile" ALTER COLUMN "status" SET DEFAULT 'pending';`
    );
  }
}
