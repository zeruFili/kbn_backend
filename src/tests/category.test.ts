import assert from "node:assert";
import { getMetadataArgsStorage } from "typeorm";
import { AppDataSource } from "../config/data-source";
import { Category } from "../entities/category";
import { Company } from "../entities/company";
import { ProfessionalProfile } from "../entities/professional-profile.entity";
import { CategoryType } from "../enums/category-type.enum";
import { categoryService } from "../services/category.service";
import { companyService } from "../services/company.service";

async function runCategoryTests() {
  console.log("Running Category tests...\n");

  // -------------------------------------------------------------
  // 0. Verify Category entity unique index on (name, type)
  // -------------------------------------------------------------
  console.log("Test 0: Verify Category unique index on [name, type]");
  const storage = getMetadataArgsStorage();
  const categoryIndices = storage.indices.filter((idx) => idx.target === Category);
  const compositeUnique = categoryIndices.find(
    (idx) =>
      idx.unique === true &&
      Array.isArray(idx.columns) &&
      idx.columns.includes("name") &&
      idx.columns.includes("type")
  );
  assert.ok(compositeUnique, "Category must retain @Index(['name', 'type'], { unique: true })");
  console.log("  ✓ Passed: Composite unique index on [name, type] verified");

  const categories: Category[] = [];
  const companies: Company[] = [];
  let catCounter = 1;
  let compCounter = 1;

  const originalGetRepository = AppDataSource.getRepository;
  (AppDataSource as any).getRepository = (entity: any) => {
    if (entity === Category) {
      return {
        createQueryBuilder: () => {
          let nameParam = "";
          let typeParam = "";
          let excludeId: string | undefined;
          return {
            where(sql: string, params: any) {
              nameParam = (params?.name || "").toLowerCase();
              typeParam = params?.type || "";
              excludeId = params?.id;
              return this;
            },
            async getOne() {
              return (
                categories.find(
                  (c) =>
                    c.name.toLowerCase() === nameParam &&
                    c.type === typeParam &&
                    (!excludeId || c.id !== excludeId)
                ) || null
              );
            },
          };
        },
        findOne: async ({ where }: any) =>
          categories.find((c) => c.id === where?.id) || null,
        create: (data: any) => ({
          id: `cccccccc-cccc-4ccc-8ccc-00000000000${catCounter++}`,
          is_active: true,
          created_at: new Date(),
          updated_at: null,
          ...data,
        }),
        save: async (cat: Category) => {
          const idx = categories.findIndex((c) => c.id === cat.id);
          if (idx >= 0) {
            categories[idx] = { ...categories[idx], ...cat };
            return categories[idx];
          }
          categories.push(cat);
          return cat;
        },
        delete: async (id: string) => {
          const idx = categories.findIndex((c) => c.id === id);
          if (idx >= 0) categories.splice(idx, 1);
        },
      };
    }

    if (entity === Company) {
      return {
        count: async ({ where }: any) =>
          companies.filter((c) => c.business_category_id === where?.business_category_id).length,
        create: (data: any) => ({
          id: `dddddddd-dddd-4ddd-8ddd-00000000000${compCounter++}`,
          ...data,
        }),
        save: async (comp: Company) => {
          companies.push(comp);
          return comp;
        },
        findOne: async ({ where }: any) =>
          companies.find((c) => c.id === where?.id) || null,
      };
    }

    if (entity === ProfessionalProfile) {
      return {
        count: async () => 0,
      };
    }

    return originalGetRepository.call(AppDataSource, entity);
  };

  try {
    // -------------------------------------------------------------
    // 1. Creating COMPANY categories
    // -------------------------------------------------------------
    console.log("Test 1: Creating COMPANY category");
    const companyLegal = await categoryService.create({
      name: "Legal",
      type: CategoryType.COMPANY,
      description: "Law firms and legal consultancies",
    });
    assert.strictEqual(companyLegal.name, "Legal");
    assert.strictEqual(companyLegal.type, CategoryType.COMPANY);
    console.log("  ✓ Passed: COMPANY category created");

    // -------------------------------------------------------------
    // 2. Creating PROFESSIONAL categories
    // -------------------------------------------------------------
    console.log("Test 2: Creating PROFESSIONAL category");
    const profAccounting = await categoryService.create({
      name: "Accounting",
      type: CategoryType.PROFESSIONAL,
      description: "Certified accountants and auditors",
    });
    assert.strictEqual(profAccounting.name, "Accounting");
    assert.strictEqual(profAccounting.type, CategoryType.PROFESSIONAL);
    console.log("  ✓ Passed: PROFESSIONAL category created");

    // -------------------------------------------------------------
    // 3. Duplicate category names under the same type
    // -------------------------------------------------------------
    console.log("Test 3: Reject duplicate category name under same type");
    await assert.rejects(
      () =>
        categoryService.create({
          name: "legal",
          type: CategoryType.COMPANY,
        }),
      (err: any) => err.statusCode === 409
    );
    await assert.rejects(
      () =>
        categoryService.create({
          name: "Accounting",
          type: CategoryType.PROFESSIONAL,
        }),
      (err: any) => err.statusCode === 409
    );
    console.log("  ✓ Passed: Duplicate names under same type rejected with 409");

    // -------------------------------------------------------------
    // 4. Same category name under different types
    // -------------------------------------------------------------
    console.log("Test 4: Allow same category name under different types");
    const profLegal = await categoryService.create({
      name: "Legal",
      type: CategoryType.PROFESSIONAL,
      description: "Individual lawyers and legal practitioners",
    });
    assert.strictEqual(profLegal.name, "Legal");
    assert.strictEqual(profLegal.type, CategoryType.PROFESSIONAL);
    assert.notStrictEqual(profLegal.id, companyLegal.id);
    console.log("  ✓ Passed: Same name 'Legal' allowed for COMPANY and PROFESSIONAL");

    // -------------------------------------------------------------
    // 5. Existing company registration category validation
    // -------------------------------------------------------------
    console.log("Test 5: Company registration accepts COMPANY category and rejects PROFESSIONAL/inactive category");
    const createdCompany = await companyService.create(
      {
        company_name: "Addis Legal Partners",
        business_category_id: companyLegal.id,
        owner_primary_contact: "Abebe",
        email: "contact@addislegal.et",
        phone_number: "+251911000010",
        physical_address: "Addis Ababa",
        description: "Corporate legal services",
        business_license: "/uploads/companys/license.pdf",
      },
      "user-1"
    );
    assert.strictEqual(createdCompany.business_category_id, companyLegal.id);

    await assert.rejects(
      () =>
        companyService.create(
          {
            company_name: "Wrong Type Biz",
            business_category_id: profLegal.id,
            owner_primary_contact: "Abebe",
            email: "wrong@addislegal.et",
            phone_number: "+251911000011",
            physical_address: "Addis Ababa",
            description: "Should fail because category is PROFESSIONAL",
            business_license: "/uploads/companys/license2.pdf",
          },
          "user-1"
        ),
      (err: any) => err.statusCode === 400 && /company/i.test(err.message)
    );

    const inactiveCompanyCat = await categoryService.create({
      name: "Archived Tech",
      type: CategoryType.COMPANY,
      is_active: false,
    });
    await assert.rejects(
      () =>
        companyService.create(
          {
            company_name: "Inactive Cat Biz",
            business_category_id: inactiveCompanyCat.id,
            owner_primary_contact: "Abebe",
            email: "inactive@biz.et",
            phone_number: "+251911000012",
            physical_address: "Addis Ababa",
            description: "Should fail because category is inactive",
            business_license: "/uploads/companys/license3.pdf",
          },
          "user-1"
        ),
      (err: any) => err.statusCode === 400 && /inactive/i.test(err.message)
    );
    console.log("  ✓ Passed: Company category validation works properly");

    console.log("\nALL CATEGORY TESTS PASSED! ✓");
  } finally {
    AppDataSource.getRepository = originalGetRepository;
  }
}

runCategoryTests().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
