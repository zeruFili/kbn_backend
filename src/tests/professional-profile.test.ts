import assert from "node:assert";
import { getMetadataArgsStorage } from "typeorm";
import { AppDataSource } from "../config/data-source";
import { ProfessionalProfile } from "../entities/professional-profile.entity";
import { Category } from "../entities/category";
import { User } from "../entities/User";
import { SocialMedia } from "../entities/social-media.entity";
import { CategoryType } from "../enums/category-type.enum";
import { ProfessionalStatus } from "../enums/professional-status.enum";
import { UserRole } from "../enums/user-role.enum";
import { UserStatus } from "../enums/user-status.enum";
import { professionalProfileService } from "../services/professional-profile.service";
import { professionalProfileController } from "../controllers/professional-profile.controller";
import { AuthRequest } from "../middlewares/auth.middleware";

async function runProfessionalProfileTests() {
  console.log("Running ProfessionalProfile tests...\n");

  // -------------------------------------------------------------
  // 0. Entity metadata & TypeORM registration checks
  // -------------------------------------------------------------
  console.log("Test 0: Verify ProfessionalProfile TypeORM metadata and registration");
  const registeredEntities = (AppDataSource.options.entities as any[]) || [];
  assert.ok(
    registeredEntities.includes(ProfessionalProfile),
    "ProfessionalProfile must be registered in AppDataSource"
  );

  const storage = getMetadataArgsStorage();
  const tableMeta = storage.tables.find((t) => t.target === ProfessionalProfile);
  assert.strictEqual(tableMeta?.name, "professional_profile");

  const relations = storage.relations.filter((r) => r.target === ProfessionalProfile);
  const userRel = relations.find((r) => r.propertyName === "user");
  const categoryRel = relations.find((r) => r.propertyName === "category");
  assert.strictEqual(userRel?.relationType, "one-to-one");
  assert.strictEqual(categoryRel?.relationType, "many-to-one");

  const joinCols = storage.joinColumns.filter((j) => j.target === ProfessionalProfile);
  assert.ok(joinCols.some((j) => j.propertyName === "user" && j.name === "user_id"));
  assert.ok(joinCols.some((j) => j.propertyName === "category" && j.name === "category_id"));

  const statusCol = storage.columns.find(
    (c) => c.target === ProfessionalProfile && c.propertyName === "status"
  );
  assert.strictEqual(statusCol?.options?.default, ProfessionalStatus.ACTIVE);
  console.log("  ✓ Passed: Entity metadata and relationships verified");

  // In-memory stores
  const users: User[] = [
    {
      id: "11111111-1111-4111-8111-111111111111",
      full_name: "Dr. Hannah Tesfaye",
      email: "hannah@example.com",
      role: UserRole.User,
      status: UserStatus.ACTIVE,
      is_active: true,
    } as User,
    {
      id: "22222222-2222-4222-8222-222222222222",
      full_name: "Atty. Dawit Alemu",
      email: "dawit@example.com",
      role: UserRole.User,
      status: UserStatus.ACTIVE,
      is_active: true,
    } as User,
    {
      id: "99999999-9999-4999-8999-999999999999",
      full_name: "Platform Admin",
      email: "admin@example.com",
      role: UserRole.Admin,
      status: UserStatus.ACTIVE,
      is_active: true,
    } as User,
  ];

  const categories: Category[] = [
    {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
      name: "Healthcare & Medicine",
      type: CategoryType.PROFESSIONAL,
      is_active: true,
    } as Category,
    {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2",
      name: "Software Engineering",
      type: CategoryType.COMPANY,
      is_active: true,
    } as Category,
    {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3",
      name: "Inactive Legal",
      type: CategoryType.PROFESSIONAL,
      is_active: false,
    } as Category,
  ];

  const profiles: ProfessionalProfile[] = [];
  let idCounter = 1;

  const originalGetRepository = AppDataSource.getRepository;
  (AppDataSource as any).getRepository = (entity: any) => {
    if (entity === ProfessionalProfile) {
      return {
        findOne: async ({ where }: any) => {
          let found: ProfessionalProfile | undefined;
          if (where?.id) found = profiles.find((p) => p.id === where.id);
          else if (where?.user_id) found = profiles.find((p) => p.user_id === where.user_id);
          if (!found) return null;
          return {
            ...found,
            user: users.find((u) => u.id === found!.user_id) as User,
            category: categories.find((c) => c.id === found!.category_id) as Category,
          };
        },
        create: (data: any) => ({
          id: `bbbbbbbb-bbbb-4bbb-8bbb-00000000000${idCounter++}`,
          status: ProfessionalStatus.ACTIVE,
          is_featured: false,
          created_at: new Date(),
          updated_at: null,
          ...data,
        }),
        save: async (entityData: ProfessionalProfile) => {
          const idx = profiles.findIndex((p) => p.id === entityData.id);
          if (idx >= 0) {
            profiles[idx] = { ...profiles[idx], ...entityData };
            return profiles[idx];
          }
          profiles.push(entityData);
          return entityData;
        },
        delete: async (id: string) => {
          const idx = profiles.findIndex((p) => p.id === id);
          if (idx >= 0) profiles.splice(idx, 1);
        },
      };
    }
    if (entity === User) {
      return {
        findOne: async ({ where }: any) =>
          users.find((u) => u.id === where?.id) || null,
      };
    }
    if (entity === Category) {
      return {
        findOne: async ({ where }: any) =>
          categories.find((c) => c.id === where?.id) || null,
      };
    }
    if (entity === SocialMedia) {
      return {
        find: async () => [],
        delete: async () => ({ affected: 0 }),
      };
    }
    return originalGetRepository.call(AppDataSource, entity);
  };

  try {
    const user1 = { id: users[0].id, role: UserRole.User };
    const user2 = { id: users[1].id, role: UserRole.User };
    const adminUser = { id: users[2].id, role: UserRole.Admin };

    // -------------------------------------------------------------
    // 1. Successful profile creation
    // -------------------------------------------------------------
    console.log("Test 1: Successful professional profile creation");
    const created = await professionalProfileService.create(
      {
        category_id: categories[0].id,
        professional_title: "Cardiologist",
        description: "10+ years clinical cardiology experience",
        years_of_experience: 10,
        educational_background: ["MD - Addis Ababa University", "Cardiology Fellowship"],
        phone_number: "+251911223344",
        email: "dr.hannah@clinic.et",
        location: "Addis Ababa",
        address: "Bole Sub-City",
      },
      user1
    );
    assert.strictEqual(created.user_id, user1.id);
    assert.strictEqual(created.category_id, categories[0].id);
    assert.strictEqual(created.professional_title, "Cardiologist");
    assert.strictEqual(created.status, ProfessionalStatus.ACTIVE);
    assert.strictEqual(created.is_featured, false);
    assert.deepStrictEqual(created.educational_background, [
      "MD - Addis Ababa University",
      "Cardiology Fellowship",
    ]);
    console.log("  ✓ Passed: Profile created with default ACTIVE status and is_featured=false");

    // Verify ACTIVE profile is publicly visible via findById
    let activeResStatus = 0;
    let activeErr: any = null;
    await professionalProfileController.findById(
      {
        params: { id: created.id },
        user: { id: user2.id, role: UserRole.User, status: UserStatus.ACTIVE },
      } as unknown as AuthRequest,
      {
        status(code: number) {
          activeResStatus = code;
          return { json: () => {} };
        },
      } as any,
      (err: any) => {
        activeErr = err;
      }
    );
    assert.strictEqual(activeErr, null);
    assert.strictEqual(activeResStatus, 200);

    // -------------------------------------------------------------
    // 2. Duplicate professional profile prevention
    // -------------------------------------------------------------
    console.log("Test 2: Duplicate professional profile prevention for same user");
    await assert.rejects(
      () =>
        professionalProfileService.create(
          {
            category_id: categories[0].id,
            professional_title: "General Practitioner",
          },
          user1
        ),
      (err: any) => err.statusCode === 409 && /already has a professional profile/i.test(err.message)
    );
    console.log("  ✓ Passed: Duplicate profile rejected with 409 Conflict");

    // -------------------------------------------------------------
    // 3. Invalid category rejection (non-existent)
    // -------------------------------------------------------------
    console.log("Test 3: Invalid (non-existent) category rejection");
    await assert.rejects(
      () =>
        professionalProfileService.create(
          {
            category_id: "00000000-0000-4000-8000-000000000999",
            professional_title: "Corporate Lawyer",
          },
          user2
        ),
      (err: any) => err.statusCode === 400 && /does not exist/i.test(err.message)
    );
    console.log("  ✓ Passed: Non-existent category rejected with 400");

    // -------------------------------------------------------------
    // 4. COMPANY category rejection when creating a professional profile
    // -------------------------------------------------------------
    console.log("Test 4: COMPANY category rejection for professional profile");
    await assert.rejects(
      () =>
        professionalProfileService.create(
          {
            category_id: categories[1].id,
            professional_title: "Software Architect",
          },
          user2
        ),
      (err: any) => err.statusCode === 400 && /professional/i.test(err.message)
    );
    console.log("  ✓ Passed: COMPANY category rejected with 400");

    // -------------------------------------------------------------
    // 5. Inactive category rejection
    // -------------------------------------------------------------
    console.log("Test 5: Inactive category rejection");
    await assert.rejects(
      () =>
        professionalProfileService.create(
          {
            category_id: categories[2].id,
            professional_title: "Corporate Lawyer",
          },
          user2
        ),
      (err: any) => err.statusCode === 400 && /inactive/i.test(err.message)
    );
    console.log("  ✓ Passed: Inactive category rejected with 400");

    // -------------------------------------------------------------
    // 6. Profile update permissions
    // -------------------------------------------------------------
    console.log("Test 6: Owner can update editable fields; non-owner receives 403 Forbidden");
    const updatedByOwner = await professionalProfileService.update(
      created.id,
      {
        professional_title: "Senior Cardiologist",
        years_of_experience: 12,
        location: "Hawassa",
      },
      user1
    );
    assert.strictEqual(updatedByOwner.professional_title, "Senior Cardiologist");
    assert.strictEqual(updatedByOwner.years_of_experience, 12);
    assert.strictEqual(updatedByOwner.location, "Hawassa");

    await assert.rejects(
      () =>
        professionalProfileService.update(
          created.id,
          { professional_title: "Hijacked Title" },
          user2
        ),
      (err: any) => err.statusCode === 403
    );
    console.log("  ✓ Passed: Owner updates succeed and other users are blocked with 403");

    // -------------------------------------------------------------
    // 7. Admin-only status changes
    // -------------------------------------------------------------
    console.log("Test 7: Admin-only status changes");
    await assert.rejects(
      () =>
        professionalProfileService.create(
          {
            category_id: categories[0].id,
            professional_title: "Lawyer",
            status: ProfessionalStatus.APPROVED,
          },
          user2
        ),
      (err: any) => err.statusCode === 403
    );

    await assert.rejects(
      () =>
        professionalProfileService.update(
          created.id,
          { status: ProfessionalStatus.APPROVED },
          user1
        ),
      (err: any) => err.statusCode === 403
    );

    await assert.rejects(
      () =>
        professionalProfileService.updateStatus(
          created.id,
          ProfessionalStatus.APPROVED,
          user1
        ),
      (err: any) => err.statusCode === 403
    );

    const approved = await professionalProfileService.updateStatus(
      created.id,
      ProfessionalStatus.APPROVED,
      adminUser
    );
    assert.strictEqual(approved.status, ProfessionalStatus.APPROVED);

    const suspended = await professionalProfileService.updateStatus(
      created.id,
      ProfessionalStatus.SUSPENDED,
      adminUser
    );
    assert.strictEqual(suspended.status, ProfessionalStatus.SUSPENDED);
    console.log("  ✓ Passed: Only administrators can modify status");

    // -------------------------------------------------------------
    // 8. Admin-only featuring functionality
    // -------------------------------------------------------------
    console.log("Test 8: Admin-only featuring functionality");
    await assert.rejects(
      () =>
        professionalProfileService.create(
          {
            category_id: categories[0].id,
            professional_title: "Lawyer",
            is_featured: true,
          },
          user2
        ),
      (err: any) => err.statusCode === 403
    );

    await assert.rejects(
      () =>
        professionalProfileService.update(
          created.id,
          { is_featured: true },
          user1
        ),
      (err: any) => err.statusCode === 403
    );

    await assert.rejects(
      () =>
        professionalProfileService.updateFeatured(created.id, true, user1),
      (err: any) => err.statusCode === 403
    );

    const featured = await professionalProfileService.updateFeatured(
      created.id,
      true,
      adminUser
    );
    assert.strictEqual(featured.is_featured, true);

    // Controller visibility check: non-approved hidden from public
    let capturedErr: any = null;
    await professionalProfileController.findById(
      {
        params: { id: created.id },
        user: { id: user2.id, role: UserRole.User, status: UserStatus.ACTIVE },
      } as unknown as AuthRequest,
      { status: () => ({ json: () => {} }) } as any,
      (err: any) => {
        capturedErr = err;
      }
    );
    assert.strictEqual(capturedErr?.statusCode, 404);
    console.log("  ✓ Passed: Only administrators can feature profiles and visibility rules hold");

    console.log("\nALL PROFESSIONAL PROFILE TESTS PASSED! ✓");
  } finally {
    AppDataSource.getRepository = originalGetRepository;
  }
}

runProfessionalProfileTests().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
