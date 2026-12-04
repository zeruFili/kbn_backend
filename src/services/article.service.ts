import { AppDataSource } from "../config/data-source";
import { Article } from "../entities/aricle";
import { Status } from "../enums/event.enum";
import { UserRole } from "../enums/user-role.enum";
import { AppError } from "../middlewares/error.middleware";
import { CreateArticleDto, UpdateArticleDto } from "../validators/article.dto";
import { generateSlug } from "../utils/slug.utils";
import { deleteFiles, syncAttachments } from "../utils/upload.utils";

const repo = () => AppDataSource.getRepository(Article);

async function ensureUnique(title: string, slug: string, id?: string): Promise<void> {
  const query = repo().createQueryBuilder("article")
    .where("(article.title = :title OR article.slug = :slug)", { title, slug });
  if (id) query.andWhere("article.id != :id", { id });
  if (await query.getOne()) throw new AppError(409, "Title or slug already exists");
}

export class ArticleService {
  async list(
    currentUser?: { id?: string; role?: UserRole },
    publicOnly = false
  ): Promise<Article[]> {
    const isAdmin = currentUser?.role === UserRole.Admin;
    const query = repo().createQueryBuilder("article")
      .leftJoinAndSelect("article.author", "author")
      .orderBy("article.publication_date", "DESC");

    if (publicOnly || !isAdmin) {
      query
        .andWhere("article.status = :status", { status: Status.PUBLISHED })
        .andWhere("article.is_active = :isActive", { isActive: true });
    }

    return query.getMany();
  }

  async listByAuthor(authorId: string): Promise<Article[]> {
    return repo().createQueryBuilder("article")
      .leftJoinAndSelect("article.author", "author")
      .where("article.author_id = :authorId", { authorId })
      .orderBy("article.created_at", "DESC")
      .addOrderBy("article.publication_date", "DESC")
      .getMany();
  }

  async findById(
    id: string,
    currentUser?: { id?: string; role?: UserRole }
  ): Promise<Article> {
    const article = await repo().findOne({
      where: { id },
      relations: { author: true },
    });
    if (!article) throw new AppError(404, "Article not found");

    const isAdmin = currentUser?.role === UserRole.Admin;
    const isAuthor = Boolean(currentUser?.id && article.author_id === currentUser.id);
    if ((!article.is_active || article.status !== Status.PUBLISHED) && !isAdmin && !isAuthor) {
      throw new AppError(404, "Article not found");
    }

    return article;
  }

  async create(
    dto: CreateArticleDto,
    currentUser: { id: string; role?: UserRole }
  ): Promise<Article> {
    const slug = generateSlug(dto.title);
    await ensureUnique(dto.title, slug);
    const isAdmin = currentUser.role === UserRole.Admin;
    const is_active = isAdmin && dto.is_active !== undefined ? dto.is_active : true;
    const saved = await repo().save(
      repo().create({
        ...dto,
        is_active,
        slug,
        author_id: currentUser.id,
      })
    );
    return this.findById(saved.id, currentUser);
  }

  async update(
    id: string,
    dto: UpdateArticleDto,
    currentUser: { id: string; role?: UserRole }
  ): Promise<Article> {
    const isAdmin = currentUser.role === UserRole.Admin;
    const article = await repo().findOne({
      where: { id },
      relations: { author: true },
    });
    if (!article) throw new AppError(404, "Article not found");

    if (!isAdmin && article.author_id !== currentUser.id) {
      throw new AppError(403, "You are not authorized to update this article");
    }

    if (dto.is_active !== undefined && !isAdmin) {
      throw new AppError(403, "Only administrators can change article active status");
    }

    const previousImages = article.featured_image;
    const title = dto.title ?? article.title;
    const slug = dto.title !== undefined ? generateSlug(title) : article.slug;
    await ensureUnique(title, slug, id);
    Object.assign(article, dto, { slug });
    const saved = await repo().save(article);
    syncAttachments(previousImages, saved.featured_image);
    return this.findById(saved.id, currentUser);
  }

  async setActiveStatus(id: string, isActive: boolean): Promise<Article> {
    const article = await repo().findOne({
      where: { id },
      relations: { author: true },
    });
    if (!article) throw new AppError(404, "Article not found");
    article.is_active = isActive;
    const saved = await repo().save(article);
    return this.findById(saved.id, { role: UserRole.Admin });
  }

  async remove(
    id: string,
    currentUser: { id: string; role?: UserRole }
  ): Promise<void> {
    const isAdmin = currentUser.role === UserRole.Admin;
    const article = await repo().findOne({
      where: { id },
      relations: { author: true },
    });
    if (!article) throw new AppError(404, "Article not found");

    if (!isAdmin && article.author_id !== currentUser.id) {
      throw new AppError(403, "You are not authorized to delete this article");
    }

    await repo().delete(id);
    deleteFiles(article.featured_image ?? []);
  }
}

export const articleService = new ArticleService();
