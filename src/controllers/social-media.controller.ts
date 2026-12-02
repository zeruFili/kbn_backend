import { Request, Response, NextFunction } from "express";
import { AuthRequest } from "../middlewares/auth.middleware";
import { AppError } from "../middlewares/error.middleware";
import { SocialMediaOwnerType } from "../enums/social-media-owner-type.enum";
import { SocialPlatform } from "../enums/social-platform.enum";
import { socialMediaService } from "../services/social-media.service";
import {
  CreateSocialMediaDto,
  UpdateSocialMediaDto,
  UpsertOwnerSocialMediaDto,
} from "../validators/social-media.dto";
import {
  contentResourceId,
  validateContentDto,
} from "../utils/content-controller.utils";

function parseOwnerType(raw: unknown): SocialMediaOwnerType {
  const normalized =
    typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (
    !normalized ||
    !Object.values(SocialMediaOwnerType).includes(
      normalized as SocialMediaOwnerType
    )
  ) {
    throw new AppError(400, `Invalid social media owner type: ${String(raw)}`);
  }
  return normalized as SocialMediaOwnerType;
}

function parsePlatform(raw: unknown): SocialPlatform {
  const normalized =
    typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (
    !normalized ||
    !Object.values(SocialPlatform).includes(normalized as SocialPlatform)
  ) {
    throw new AppError(400, `Invalid social media platform: ${String(raw)}`);
  }
  return normalized as SocialPlatform;
}

export class SocialMediaController {
  async findAll(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const owner_id = req.query.owner_id as string | undefined;
      const owner_type = req.query.owner_type
        ? parseOwnerType(req.query.owner_type)
        : undefined;
      const platform = req.query.platform
        ? parsePlatform(req.query.platform)
        : undefined;

      const data = await socialMediaService.findAll({
        owner_id,
        owner_type,
        platform,
      });

      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async findByOwner(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const ownerType = parseOwnerType(req.params.ownerType);
      const ownerId = req.params.ownerId as string;
      if (!ownerId) {
        throw new AppError(400, "Owner ID is required");
      }

      const data = await socialMediaService.findByOwner(ownerId, ownerType);
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async findById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const id = contentResourceId(req);
      const data = await socialMediaService.findById(id);
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async create(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) {
        throw new AppError(401, "Unauthorized");
      }

      const dto = await validateContentDto(CreateSocialMediaDto, req.body);
      const data = await socialMediaService.create(dto, req.user);

      res.status(201).json({
        success: true,
        data,
        message: "Social media account added successfully",
      });
    } catch (error) {
      next(error);
    }
  }

  async upsertForOwner(
    req: AuthRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      if (!req.user) {
        throw new AppError(401, "Unauthorized");
      }

      const ownerType = parseOwnerType(req.params.ownerType);
      const ownerId = req.params.ownerId as string;
      if (!ownerId) {
        throw new AppError(400, "Owner ID is required");
      }

      const dto = await validateContentDto(UpsertOwnerSocialMediaDto, req.body);
      const data = await socialMediaService.upsertForOwner(
        ownerId,
        ownerType,
        dto.platform,
        dto.link,
        req.user
      );

      res.status(200).json({
        success: true,
        data,
        message: "Social media account saved successfully",
      });
    } catch (error) {
      next(error);
    }
  }

  async update(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) {
        throw new AppError(401, "Unauthorized");
      }

      const id = contentResourceId(req);
      const dto = await validateContentDto(UpdateSocialMediaDto, req.body);
      const data = await socialMediaService.update(id, dto, req.user);

      res.status(200).json({
        success: true,
        data,
        message: "Social media account updated successfully",
      });
    } catch (error) {
      next(error);
    }
  }

  async remove(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) {
        throw new AppError(401, "Unauthorized");
      }

      const id = contentResourceId(req);
      await socialMediaService.remove(id, req.user);

      res.status(200).json({
        success: true,
        message: "Social media account deleted successfully",
      });
    } catch (error) {
      next(error);
    }
  }

  async removeByOwnerAndPlatform(
    req: AuthRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      if (!req.user) {
        throw new AppError(401, "Unauthorized");
      }

      const ownerType = parseOwnerType(req.params.ownerType);
      const ownerId = req.params.ownerId as string;
      const platform = parsePlatform(req.params.platform);

      await socialMediaService.removeByOwnerAndPlatform(
        ownerId,
        ownerType,
        platform,
        req.user
      );

      res.status(200).json({
        success: true,
        message: "Social media account deleted successfully",
      });
    } catch (error) {
      next(error);
    }
  }
}

export const socialMediaController = new SocialMediaController();
