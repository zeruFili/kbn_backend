import assert from "node:assert";
import { getMetadataArgsStorage } from "typeorm";
import { AppDataSource } from "../config/data-source";
import { SocialMedia } from "../entities/social-media.entity";
import { User } from "../entities/User";
import { Company } from "../entities/company";
import { ProfessionalProfile } from "../entities/professional-profile.entity";
import { SocialMediaOwnerType } from "../enums/social-media-owner-type.enum";
import { SocialPlatform } from "../enums/social-platform.enum";
import { UserRole } from "../enums/user-role.enum";
import { socialMediaService } from "../services/social-media.service";
import { RefactorUserSocialMediaToSocialMedia1724000000000 } from "../migrations/1724000000000-RefactorUserSocialMediaToSocialMedia";

async function runSocialMediaTests() {
  console.log("Running SocialMedia tests...\n");

  // -------------------------------------------------------------
  // 0. Entity metadata & polymorphic design checks
  // -------------------------------------------------------------
  console.log("Test 0: Verify SocialMedia entity metadata, table name, and absence of owner FK");
  const registeredEntities = (AppDataSource.options.entities as any[]) || [];
  assert.ok(
    registeredEntities.includes(SocialMedia),
    "SocialMedia must be registered in AppDataSource"
  );

  const storage = getMetadataArgsStorage();
  const tableMeta = storage.tables.find((t) => t.target === SocialMedia);
  assert.strictEqual(tableMeta?.name, "social_media");

  const smRelations = storage.relations.filter((r) => r.target === SocialMedia);
  assert.strictEqual(
    smRelations.length,
    0,
    "SocialMedia must NOT have @ManyToOne / FK relation on owner_id"
  );

  const smJoinCols = storage.joinColumns.filter((j) => j.target === SocialMedia);
  assert.strictEqual(
    smJoinCols.length,
    0,
    "SocialMedia must NOT have @JoinColumn on owner_id"
  );

  const smIndices = storage.indices.filter((i) => i.target === SocialMedia);
  const uniqueComposite = smIndices.find(
    (i) =>
      i.unique === true &&
      Array.isArray(i.columns) &&
      i.columns.includes("owner_id") &&
      i.columns.includes("owner_type") &&
      i.columns.includes("platform")
  );
  assert.ok(
    uniqueComposite,
    "SocialMedia must have unique index on ['owner_id', 'owner_type', 'platform']"
  );
  console.log("  ✓ Passed: Polymorphic entity metadata verified");

  // In-memory fixtures
  const user1Id = "11111111-1111-4111-8111-111111111111";
  const user2Id = "22222222-2222-4222-8222-222222222222";
  const adminId = "99999999-9999-4999-8999-999999999999";
  const company1Id = "33333333-3333-4333-8333-333333333333";
  const prof1Id = "44444444-4444-4444-8444-444444444444";

  const users: User[] = [
    { id: user1Id, full_name: "User One", role: UserRole.User } as User,
    { id: user2Id, full_name: "User Two", role: UserRole.User } as User,
    { id: adminId, full_name: "Admin", role: UserRole.Admin } as User,
  ];
  const companies: Company[] = [
    { id: company1Id, company_name: "KBN Tech", created_by: user1Id } as Company,
  ];
  const professionals: ProfessionalProfile[] = [
    {
      id: prof1Id,
      user_id: user1Id,
      professional_title: "Architect",
    } as ProfessionalProfile,
  ];

  // Simulate an existing legacy user_social_media record migrated to social_media
  const existingMigratedId = "eeeeeeee-eeee-4eee-8eee-000000000001";
  const socialMediaRows: SocialMedia[] = [
    {
      id: existingMigratedId,
      owner_id: user1Id,
      owner_type: SocialMediaOwnerType.USER,
      platform: SocialPlatform.TELEGRAM,
      link: "https://t.me/legacy_user1",
      created_at: new Date("2025-01-01T00:00:00Z"),
      updated_at: null,
      created_by: user1Id,
    },
  ];
  let smCounter = 2;

  const originalGetRepository = AppDataSource.getRepository;
  (AppDataSource as any).getRepository = (entity: any) => {
    if (entity === SocialMedia) {
      return {
        find: async ({ where }: any = {}) => {
          return socialMediaRows.filter((row) => {
            if (where?.owner_id && row.owner_id !== where.owner_id) return false;
            if (where?.owner_type && row.owner_type !== where.owner_type) return false;
            if (where?.platform && row.platform !== where.platform) return false;
            return true;
          });
        },
        findOne: async ({ where }: any) => {
          return (
            socialMediaRows.find((row) => {
              if (where?.id && row.id !== where.id) return false;
              if (where?.owner_id && row.owner_id !== where.owner_id) return false;
              if (where?.owner_type && row.owner_type !== where.owner_type) return false;
              if (where?.platform && row.platform !== where.platform) return false;
              return true;
            }) || null
          );
        },
        create: (data: any) => ({
          id: `eeeeeeee-eeee-4eee-8eee-00000000000${smCounter++}`,
          created_at: new Date(),
          updated_at: null,
          ...data,
        }),
        save: async (row: SocialMedia) => {
          const idx = socialMediaRows.findIndex((r) => r.id === row.id);
          if (idx >= 0) {
            socialMediaRows[idx] = { ...socialMediaRows[idx], ...row };
            return socialMediaRows[idx];
          }
          socialMediaRows.push(row);
          return row;
        },
        delete: async (id: string) => {
          const idx = socialMediaRows.findIndex((r) => r.id === id);
          if (idx >= 0) socialMediaRows.splice(idx, 1);
        },
      };
    }
    if (entity === User) {
      return {
        findOne: async ({ where }: any) =>
          users.find((u) => u.id === where?.id) || null,
      };
    }
    if (entity === Company) {
      return {
        findOne: async ({ where }: any) =>
          companies.find((c) => c.id === where?.id) || null,
      };
    }
    if (entity === ProfessionalProfile) {
      return {
        findOne: async ({ where }: any) =>
          professionals.find((p) => p.id === where?.id) || null,
      };
    }
    return originalGetRepository.call(AppDataSource, entity);
  };

  try {
    const user1Ctx = { id: user1Id, role: UserRole.User };
    const user2Ctx = { id: user2Id, role: UserRole.User };
    const adminCtx = { id: adminId, role: UserRole.Admin };

    // -------------------------------------------------------------
    // 1. Existing migrated user social media records remain accessible
    // -------------------------------------------------------------
    console.log("Test 1: Existing migrated user social media record remains accessible");
    const migratedRecords = await socialMediaService.findByOwner(
      user1Id,
      SocialMediaOwnerType.USER
    );
    assert.strictEqual(migratedRecords.length, 1);
    assert.strictEqual(migratedRecords[0].id, existingMigratedId);
    assert.strictEqual(migratedRecords[0].owner_type, SocialMediaOwnerType.USER);
    assert.strictEqual(migratedRecords[0].link, "https://t.me/legacy_user1");
    console.log("  ✓ Passed: Migrated record accessible with owner_type='user'");

    // -------------------------------------------------------------
    // 2. Creating USER social media record
    // -------------------------------------------------------------
    console.log("Test 2: Creating USER social media record");
    const userSm = await socialMediaService.create(
      {
        owner_id: user1Id,
        owner_type: SocialMediaOwnerType.USER,
        platform: SocialPlatform.LINKEDIN,
        link: "https://linkedin.com/in/user1",
      },
      user1Ctx
    );
    assert.strictEqual(userSm.owner_id, user1Id);
    assert.strictEqual(userSm.owner_type, SocialMediaOwnerType.USER);
    assert.strictEqual(userSm.platform, SocialPlatform.LINKEDIN);
    console.log("  ✓ Passed: USER social media created");

    // -------------------------------------------------------------
    // 3. Creating COMPANY social media record
    // -------------------------------------------------------------
    console.log("Test 3: Creating COMPANY social media record");
    const companySm = await socialMediaService.create(
      {
        owner_id: company1Id,
        owner_type: SocialMediaOwnerType.COMPANY,
        platform: SocialPlatform.LINKEDIN,
        link: "https://linkedin.com/company/kbn-tech",
      },
      user1Ctx
    );
    assert.strictEqual(companySm.owner_id, company1Id);
    assert.strictEqual(companySm.owner_type, SocialMediaOwnerType.COMPANY);
    assert.strictEqual(companySm.platform, SocialPlatform.LINKEDIN);
    console.log("  ✓ Passed: COMPANY social media created");

    // -------------------------------------------------------------
    // 4. Creating PROFESSIONAL social media record
    // -------------------------------------------------------------
    console.log("Test 4: Creating PROFESSIONAL social media record");
    const profSm = await socialMediaService.create(
      {
        owner_id: prof1Id,
        owner_type: SocialMediaOwnerType.PROFESSIONAL,
        platform: SocialPlatform.LINKEDIN,
        link: "https://linkedin.com/in/architect-prof1",
      },
      user1Ctx
    );
    assert.strictEqual(profSm.owner_id, prof1Id);
    assert.strictEqual(profSm.owner_type, SocialMediaOwnerType.PROFESSIONAL);
    assert.strictEqual(profSm.platform, SocialPlatform.LINKEDIN);
    console.log("  ✓ Passed: PROFESSIONAL social media created");

    // -------------------------------------------------------------
    // 5. Same platform allowed for different owners
    // -------------------------------------------------------------
    console.log("Test 5: Same platform allowed across different owners / owner types");
    assert.strictEqual(userSm.platform, SocialPlatform.LINKEDIN);
    assert.strictEqual(companySm.platform, SocialPlatform.LINKEDIN);
    assert.strictEqual(profSm.platform, SocialPlatform.LINKEDIN);
    console.log("  ✓ Passed: LINKEDIN allowed for USER, COMPANY, and PROFESSIONAL");

    // -------------------------------------------------------------
    // 6. Duplicate platform prevention for the same owner
    // -------------------------------------------------------------
    console.log("Test 6: Duplicate platform prevention for same owner");
    await assert.rejects(
      () =>
        socialMediaService.create(
          {
            owner_id: prof1Id,
            owner_type: SocialMediaOwnerType.PROFESSIONAL,
            platform: SocialPlatform.LINKEDIN,
            link: "https://linkedin.com/in/duplicate",
          },
          user1Ctx
        ),
      (err: any) => err.statusCode === 409
    );
    console.log("  ✓ Passed: Duplicate platform for same owner rejected with 409");

    // -------------------------------------------------------------
    // 7. Invalid owner rejection
    // -------------------------------------------------------------
    console.log("Test 7: Invalid owner rejection across all owner types");
    const missingId = "99999999-0000-4000-8000-000000000000";
    for (const ownerType of [
      SocialMediaOwnerType.USER,
      SocialMediaOwnerType.COMPANY,
      SocialMediaOwnerType.PROFESSIONAL,
    ]) {
      await assert.rejects(
        () =>
          socialMediaService.create(
            {
              owner_id: missingId,
              owner_type: ownerType,
              platform: SocialPlatform.X,
              link: "https://x.com/missing",
            },
            adminCtx
          ),
        (err: any) => err.statusCode === 404
      );
    }
    console.log("  ✓ Passed: Non-existent USER, COMPANY, and PROFESSIONAL owners rejected with 404");

    // -------------------------------------------------------------
    // 8. Unauthorized owner modification rejection
    // -------------------------------------------------------------
    console.log("Test 8: Unauthorized owner modification rejection");
    await assert.rejects(
      () =>
        socialMediaService.create(
          {
            owner_id: user1Id,
            owner_type: SocialMediaOwnerType.USER,
            platform: SocialPlatform.YOUTUBE,
            link: "https://youtube.com/@user1",
          },
          user2Ctx
        ),
      (err: any) => err.statusCode === 403
    );

    await assert.rejects(
      () =>
        socialMediaService.update(
          companySm.id,
          { link: "https://linkedin.com/company/hijacked" },
          user2Ctx
        ),
      (err: any) => err.statusCode === 403
    );

    await assert.rejects(
      () => socialMediaService.remove(profSm.id, user2Ctx),
      (err: any) => err.statusCode === 403
    );

    // Admin can manage any owner's social media
    const adminUpdated = await socialMediaService.update(
      profSm.id,
      { link: "https://linkedin.com/in/architect-verified" },
      adminCtx
    );
    assert.strictEqual(adminUpdated.link, "https://linkedin.com/in/architect-verified");
    console.log("  ✓ Passed: Unauthorized modifications blocked with 403; admin allowed");

    // -------------------------------------------------------------
    // 9. Verify migration SQL structure preserves user_social_media data
    // -------------------------------------------------------------
    console.log("Test 9: Verify migration SQL renames table, adds owner_type='user', and updates indexes");
    const executedQueries: string[] = [];
    const mockQueryRunner: any = {
      query: async (sql: string) => {
        executedQueries.push(sql);
        return [];
      },
    };
    const migration = new RefactorUserSocialMediaToSocialMedia1724000000000();
    await migration.up(mockQueryRunner);
    const allUpSql = executedQueries.join("\n");
    assert.ok(allUpSql.includes(`RENAME TO "social_media"`));
    assert.ok(allUpSql.includes(`RENAME COLUMN "user_id" TO "owner_id"`));
    assert.ok(allUpSql.includes(`UPDATE "social_media" SET "owner_type" = 'user'`));
    assert.ok(allUpSql.includes(`"IDX_social_media_owner_platform"`));
    assert.ok(allUpSql.includes(`("owner_id", "owner_type", "platform")`));
    assert.ok(!allUpSql.toLowerCase().includes("drop table"));

    executedQueries.length = 0;
    await migration.down(mockQueryRunner);
    const allDownSql = executedQueries.join("\n");
    assert.ok(allDownSql.includes(`RENAME TO "user_social_media"`));
    assert.ok(allDownSql.includes(`RENAME COLUMN "owner_id" TO "user_id"`));
    console.log("  ✓ Passed: Migration up() and down() preserve data and update schema cleanly");

    console.log("\nALL SOCIAL MEDIA TESTS PASSED! ✓");
  } finally {
    AppDataSource.getRepository = originalGetRepository;
  }
}

runSocialMediaTests().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
