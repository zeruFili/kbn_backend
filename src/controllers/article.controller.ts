import { NextFunction, Request, Response } from "express";
import { AuthRequest } from "../middlewares/auth.middleware";
import { CreateArticleDto, UpdateArticleDto } from "../validators/article.dto";
import { articleService } from "../services/article.service";
import {
  contentAdminId,
  contentResourceId,
  optionalStringArray,
  validateContentDto,
} from "../utils/content-controller.utils";
import { cleanupUploadedFiles, getFilePathsFromRequest } from "../utils/upload.utils";
import { Status } from "../enums/event.enum";
import { AppError } from "../middlewares/error.middleware";

function parseOptionalBoolean(value: unknown): boolean | undefined {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true") return true;
    if (normalized === "false") return false;
  }
  return undefined;
}

export class ArticleController {
  async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authReq = req as AuthRequest;
      const currentUser = authReq.user
        ? { id: authReq.user.id, role: authReq.user.role }
        : undefined;
      const publicOnly = req.query.public === "true";
      res.status(200).json({ success: true, data: await articleService.list(currentUser, publicOnly) });
    } catch (error) {
      next(error);
    }
  }

  async listMine(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = contentAdminId(req);
      res.status(200).json({ success: true, data: await articleService.listByAuthor(userId) });
    } catch (error) {
      next(error);
    }
  }

  async findById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authReq = req as AuthRequest;
      const currentUser = authReq.user
        ? { id: authReq.user.id, role: authReq.user.role }
        : undefined;
      res.status(200).json({
        success: true,
        data: await articleService.findById(contentResourceId(req), currentUser),
      });
    } catch (error) {
      next(error);
    }
  }

  async create(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = contentAdminId(req);
      const uploadedFiles = getFilePathsFromRequest(req, "article");
      let featured_image: string[] = [];

      if (uploadedFiles.length > 0) {
        featured_image = Array.from(new Set(uploadedFiles));
      } else if (req.body.image && typeof req.body.image === "string" && req.body.image.trim()) {
        featured_image = [req.body.image.trim()];
      } else if (req.body.featured_image) {
        const bodyImages = optionalStringArray(req.body.featured_image);
        if (bodyImages) featured_image = Array.from(new Set(bodyImages));
      }

      const rawDate = req.body.publication_date || req.body.publicationDate || req.body.date;
      const publicationDate = rawDate ? new Date(rawDate) : new Date();

      const rawStatus = (req.body.status || "published").toString().toLowerCase();
      const status = rawStatus === "published" ? Status.PUBLISHED : Status.DRAFT;
      const isActive = parseOptionalBoolean(req.body.is_active ?? req.body.isActive);

      const payload = {
        title: req.body.title?.trim() || "",
        topic: req.body.topic?.trim() || "General",
        publication_date: publicationDate,
        status,
        excerpt: (req.body.excerpt || req.body.description || req.body.content || "").trim(),
        ...(featured_image.length > 0 ? { featured_image } : {}),
        ...(isActive !== undefined ? { is_active: isActive } : {}),
      };

      const dto = await validateContentDto(CreateArticleDto, payload);
      const data = await articleService.create(dto, {
        id: userId,
        role: req.user?.role,
      });

      res.status(201).json({
        success: true,
        data,
        message: "Article created successfully",
      });
    } catch (error) {
      cleanupUploadedFiles(req);
      next(error);
    }
  }

  async update(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = contentAdminId(req);
      const uploadedFiles = getFilePathsFromRequest(req, "article");
      let featured_image: string[] | null | undefined = undefined;

      if (uploadedFiles.length > 0) {
        featured_image = Array.from(new Set(uploadedFiles));
      } else if (req.body.removeImage === "true" || req.body.removeImage === true) {
        featured_image = [];
      } else if (req.body.image && typeof req.body.image === "string" && req.body.image.trim()) {
        featured_image = [req.body.image.trim()];
      } else if (req.body.featured_image !== undefined) {
        const parsed = optionalStringArray(req.body.featured_image);
        featured_image = parsed ? Array.from(new Set(parsed)) : parsed;
      }

      const rawDate = req.body.publication_date || req.body.publicationDate || req.body.date;
      const publicationDate = rawDate ? new Date(rawDate) : undefined;

      const rawStatus = req.body.status !== undefined ? req.body.status.toString().toLowerCase() : undefined;
      const status = rawStatus !== undefined ? (rawStatus === "published" ? Status.PUBLISHED : Status.DRAFT) : undefined;
      const isActive = parseOptionalBoolean(req.body.is_active ?? req.body.isActive);

      const payload = {
        ...(req.body.title !== undefined ? { title: req.body.title.trim() } : {}),
        ...(req.body.topic !== undefined ? { topic: req.body.topic.trim() } : {}),
        ...(req.body.excerpt !== undefined || req.body.description !== undefined || req.body.content !== undefined
          ? { excerpt: (req.body.excerpt || req.body.description || req.body.content || "").trim() }
          : {}),
        ...(publicationDate !== undefined ? { publication_date: publicationDate } : {}),
        ...(status !== undefined ? { status } : {}),
        ...(featured_image !== undefined ? { featured_image } : {}),
        ...(isActive !== undefined ? { is_active: isActive } : {}),
      };

      const dto = await validateContentDto(UpdateArticleDto, payload);
      const data = await articleService.update(contentResourceId(req), dto, {
        id: userId,
        role: req.user?.role,
      });

      res.status(200).json({
        success: true,
        data,
        message: "Article updated successfully",
      });
    } catch (error) {
      cleanupUploadedFiles(req);
      next(error);
    }
  }

  async updateStatus(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const isActive = parseOptionalBoolean(req.body.is_active ?? req.body.isActive);
      if (isActive === undefined) {
        throw new AppError(400, "is_active boolean field is required");
      }
      const data = await articleService.setActiveStatus(contentResourceId(req), isActive);
      res.status(200).json({
        success: true,
        data,
        message: `Article ${isActive ? "activated" : "deactivated"} successfully`,
      });
    } catch (error) {
      next(error);
    }
  }

  async remove(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = contentAdminId(req);
      await articleService.remove(contentResourceId(req), {
        id: userId,
        role: req.user?.role,
      });
      res.status(200).json({ success: true, message: "Article deleted successfully" });
    } catch (error) {
      next(error);
    }
  }
}

export const articleController = new ArticleController();
