import assert from "node:assert";
import { getMetadataArgsStorage } from "typeorm";
import { AppDataSource } from "../config/data-source";
import { Article } from "../entities/aricle";
import { Status } from "../enums/event.enum";
import { UserRole } from "../enums/user-role.enum";
import { articleService } from "../services/article.service";

async function runArticleAccessTests() {
  console.log("Running Article Access & is_active tests...\n");

  // 1. Verify Article entity has is_active column with default true
  const storage = getMetadataArgsStorage();
  const isActiveCol = storage.columns.find(
    (col) => col.target === Article && col.propertyName === "is_active"
  );
  assert.ok(isActiveCol, "Article entity must define is_active column");
  assert.strictEqual(isActiveCol.options.type, "boolean");
  assert.strictEqual(isActiveCol.options.default, true);
  console.log("  ✓ Passed: Article.is_active column metadata (boolean, default true)");

  const store: Article[] = [];
  let counter = 1;

  const originalGetRepository = AppDataSource.getRepository;
  (AppDataSource as any).getRepository = (entity: any) => {
    if (entity !== Article) return originalGetRepository.call(AppDataSource, entity);

    return {
      createQueryBuilder: () => {
        let statusFilter: Status | undefined;
        let activeFilter: boolean | undefined;
        let authorFilter: string | undefined;
        let titleFilter: string | undefined;
        let slugFilter: string | undefined;
        let excludeId: string | undefined;

        const qb: any = {
          leftJoinAndSelect() {
            return qb;
          },
          orderBy() {
            return qb;
          },
          addOrderBy() {
            return qb;
          },
          where(sql: string, params: any) {
            if (sql.includes("article.author_id")) {
              authorFilter = params.authorId;
            }
            if (sql.includes("article.title")) {
              titleFilter = params.title;
              slugFilter = params.slug;
            }
            return qb;
          },
          andWhere(sql: string, params: any) {
            if (sql.includes("article.status")) statusFilter = params.status;
            if (sql.includes("article.is_active")) activeFilter = params.isActive;
            if (sql.includes("article.id !=")) excludeId = params.id;
            return qb;
          },
          async getOne() {
            return (
              store.find(
                (a) =>
                  (a.title === titleFilter || a.slug === slugFilter) &&
                  (!excludeId || a.id !== excludeId)
              ) || null
            );
          },
          async getMany() {
            return store.filter((a) => {
              if (statusFilter !== undefined && a.status !== statusFilter) return false;
              if (activeFilter !== undefined && a.is_active !== activeFilter) return false;
              if (authorFilter !== undefined && a.author_id !== authorFilter) return false;
              return true;
            });
          },
        };
        return qb;
      },
      create(data: Partial<Article>) {
        return {
          ...data,
          is_active: data.is_active ?? true,
        } as Article;
      },
      async save(entityData: Partial<Article>) {
        if (!entityData.id) {
          const created = {
            ...entityData,
            id: `art-${counter++}`,
            created_at: new Date(),
          } as Article;
          store.push(created);
          return created;
        }
        const idx = store.findIndex((a) => a.id === entityData.id);
        if (idx >= 0) {
          store[idx] = { ...store[idx], ...entityData } as Article;
          return store[idx];
        }
        throw new Error("Not found");
      },
      async findOne({ where }: any) {
        return store.find((a) => a.id === where.id) || null;
      },
      async delete(id: string) {
        const idx = store.findIndex((a) => a.id === id);
        if (idx >= 0) store.splice(idx, 1);
      },
    };
  };

  try {
    const userA = { id: "user-a", role: UserRole.User };
    const userB = { id: "user-b", role: UserRole.User };
    const admin = { id: "admin-1", role: UserRole.Admin };

    // 2. Non-admin creates article -> is_active defaults to true even if false passed
    const createdByA = await articleService.create(
      {
        title: "Faith in Finance",
        topic: "Finance",
        publication_date: new Date(),
        status: Status.PUBLISHED,
        excerpt: "Stewardship principles.",
        is_active: false,
      },
      userA
    );
    assert.strictEqual(createdByA.is_active, true, "Non-admin creation must default is_active to true");
    assert.strictEqual(createdByA.author_id, userA.id);
    console.log("  ✓ Passed: Non-admin article creation defaults is_active to true");

    // 3. Non-admin cannot edit another user's article
    await assert.rejects(
      () => articleService.update(createdByA.id, { title: "Hijacked" }, userB),
      (err: any) => err.statusCode === 403
    );
    console.log("  ✓ Passed: Non-admin blocked (403) from editing another user's article");

    // 4. Non-admin cannot change is_active on their own article
    await assert.rejects(
      () => articleService.update(createdByA.id, { is_active: false }, userA),
      (err: any) => err.statusCode === 403
    );
    console.log("  ✓ Passed: Non-admin blocked (403) from changing is_active");

    // 5. Non-admin can edit their own article
    const updatedByA = await articleService.update(
      createdByA.id,
      { title: "Faith in Modern Finance" },
      userA
    );
    assert.strictEqual(updatedByA.title, "Faith in Modern Finance");
    console.log("  ✓ Passed: Author can update their own article");

    // 6. Admin can deactivate -> hidden from public listing, visible to admin & author
    const deactivated = await articleService.setActiveStatus(createdByA.id, false);
    assert.strictEqual(deactivated.is_active, false);

    const publicList = await articleService.list(undefined);
    assert.strictEqual(publicList.length, 0, "Deactivated article must not appear in public listing");

    const adminPublicPreview = await articleService.list(admin, true);
    assert.strictEqual(adminPublicPreview.length, 0, "Public-only query must hide deactivated article even for admin");

    const adminList = await articleService.list(admin);
    assert.strictEqual(adminList.length, 1, "Admin list must include deactivated articles");

    const authorList = await articleService.listByAuthor(userA.id);
    assert.strictEqual(authorList.length, 1, "Author list must include their deactivated article");
    console.log("  ✓ Passed: Admin deactivation hides article from public listing while keeping it in admin & author lists");

    // 7. Admin reactivates -> visible in public listing again
    await articleService.setActiveStatus(createdByA.id, true);
    const publicAfterReactivate = await articleService.list(undefined);
    assert.strictEqual(publicAfterReactivate.length, 1);
    console.log("  ✓ Passed: Admin reactivation restores article to public listing");

    // 8. Non-admin cannot delete another user's article, author can delete own
    await assert.rejects(
      () => articleService.remove(createdByA.id, userB),
      (err: any) => err.statusCode === 403
    );
    await articleService.remove(createdByA.id, userA);
    assert.strictEqual(store.length, 0);
    console.log("  ✓ Passed: Ownership enforced on delete");

    console.log("\nAll Article Access & is_active tests passed!");
  } finally {
    (AppDataSource as any).getRepository = originalGetRepository;
  }
}

runArticleAccessTests().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
