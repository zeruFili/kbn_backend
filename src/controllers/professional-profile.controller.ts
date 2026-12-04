import { Request, Response, NextFunction } from "express";
import { AuthRequest } from "../middlewares/auth.middleware";
import { AppError } from "../middlewares/error.middleware";
import { ProfessionalStatus } from "../enums/professional-status.enum";
import { SocialMediaOwnerType } from "../enums/social-media-owner-type.enum";
import { SocialPlatform } from "../enums/social-platform.enum";
import { UserRole } from "../enums/user-role.enum";
import { professionalProfileService } from "../services/professional-profile.service";
import { socialMediaService } from "../services/social-media.service";
import {
  CreateProfessionalProfileDto,
  UpdateProfessionalProfileDto,
  UpdateProfessionalStatusDto,
  UpdateProfessionalFeaturedDto,
} from "../validators/professional-profile.dto";
import { UpsertOwnerSocialMediaDto } from "../validators/social-media.dto";
import {
  contentResourceId,
  validateContentDto,
} from "../utils/content-controller.utils";
import {
  cleanupUploadedFiles,
  getUploadedFilePath,
} from "../utils/upload.utils";

function resolveProfessionalFiles(req: Request): {
  profileImageUrl?: string;
  licenseDocumentUrl?: string;
} {
  const profileImageUrl =
    getUploadedFilePath(req, "profile_image_url", "professionals") ||
    getUploadedFilePath(req, "profile_image", "professionals") ||
    getUploadedFilePath(req, "profileImage", "professionals") ||
    getUploadedFilePath(req, "avatar", "professionals") ||
    getUploadedFilePath(req, "image", "professionals") ||
    (typeof req.body.profile_image_url === "string"
      ? req.body.profile_image_url
      : undefined);

  const licenseDocumentUrl =
    getUploadedFilePath(req, "license_document_url", "professionals") ||
    getUploadedFilePath(req, "license_document", "professionals") ||
    getUploadedFilePath(req, "license", "professionals") ||
    (typeof req.body.license_document_url === "string"
      ? req.body.license_document_url
      : undefined);

  return { profileImageUrl, licenseDocumentUrl };
}

export class ProfessionalProfileController {
  async findAll(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const page = req.query.page ? parseInt(req.query.page as string, 10) : 1;
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 20;
      const search = req.query.search as string | undefined;
      const category_id = (req.query.category_id ?? req.query.categoryId) as
        | string
        | undefined;
      const rawStatus = req.query.status as string | undefined;
      const status = rawStatus
        ? (rawStatus.trim().toLowerCase() as ProfessionalStatus)
        : undefined;
      const isFeaturedParam = req.query.is_featured as string | undefined;
      const is_featured =
        isFeaturedParam !== undefined ? isFeaturedParam === "true" : undefined;
      const user_id = req.query.user_id as string | undefined;
      const sort_by = req.query.sort_by as
        | "created_at"
        | "professional_title"
        | "years_of_experience"
        | "updated_at"
        | undefined;
      const sort_order =
        (req.query.sort_order as string)?.toUpperCase() === "ASC"
          ? "ASC"
          : "DESC";

      if (status && !Object.values(ProfessionalStatus).includes(status)) {
        res.status(400).json({
          success: false,
          message: `Invalid professional status: ${status}`,
        });
        return;
      }

      const authReq = req as AuthRequest;
      const currentUser = authReq.user
        ? { id: authReq.user.id, role: authReq.user.role, email: authReq.user.email }
        : undefined;

      const result = await professionalProfileService.findAll(
        {
          page,
          limit,
          search,
          category_id,
          status,
          is_featured,
          user_id,
          sort_by,
          sort_order,
        },
        currentUser
      );

      res.status(200).json({ success: true, ...result });
    } catch (error) {
      next(error);
    }
  }

  async findMyProfile(
    req: AuthRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      if (!req.user) {
        throw new AppError(401, "Unauthorized");
      }

      const profile = await professionalProfileService.findByUserId(req.user.id);
      if (!profile) {
        res.status(404).json({
          success: false,
          message: "No professional profile found for current user",
        });
        return;
      }

      res.status(200).json({ success: true, data: profile });
    } catch (error) {
      next(error);
    }
  }

  async findById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const id = contentResourceId(req);
      const profile = await professionalProfileService.findById(id);

      const authReq = req as AuthRequest;
      const isAdmin = authReq.user?.role === UserRole.Admin;
      const isOwner = Boolean(authReq.user?.id && profile.user_id === authReq.user.id);

      const isVisibleStatus =
        profile.status === ProfessionalStatus.ACTIVE ||
        profile.status === ProfessionalStatus.APPROVED;

      if (!isVisibleStatus && !isAdmin && !isOwner) {
        throw new AppError(404, "Professional profile not found");
      }

      res.status(200).json({ success: true, data: profile });
    } catch (error) {
      next(error);
    }
  }

  async create(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) {
        cleanupUploadedFiles(req);
        throw new AppError(401, "Unauthorized");
      }

      const { profileImageUrl, licenseDocumentUrl } = resolveProfessionalFiles(req);

      let socialMedia = req.body.social_media;
      if (typeof socialMedia === "string") {
        try {
          socialMedia = JSON.parse(socialMedia);
        } catch {}
      }

      const payload: Record<string, unknown> = {
        ...req.body,
        ...(req.body.categoryId && !req.body.category_id
          ? { category_id: req.body.categoryId }
          : {}),
        ...(profileImageUrl ? { profile_image_url: profileImageUrl } : {}),
        ...(licenseDocumentUrl ? { license_document_url: licenseDocumentUrl } : {}),
        ...(socialMedia !== undefined ? { social_media: socialMedia } : {}),
      };

      const dto = await validateContentDto(CreateProfessionalProfileDto, payload);
      const profile = await professionalProfileService.create(dto, req.user);

      res.status(201).json({
        success: true,
        data: profile,
        message: "Professional profile created successfully",
      });
    } catch (error) {
      cleanupUploadedFiles(req);
      next(error);
    }
  }

  async update(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) {
        cleanupUploadedFiles(req);
        throw new AppError(401, "Unauthorized");
      }

      const id = contentResourceId(req);
      const { profileImageUrl, licenseDocumentUrl } = resolveProfessionalFiles(req);

      let socialMedia = req.body.social_media;
      if (typeof socialMedia === "string") {
        try {
          socialMedia = JSON.parse(socialMedia);
        } catch {}
      }

      const isImageRemoved =
        req.body.remove_profile_image === "true" ||
        req.body.remove_profile_image === true ||
        req.body.profile_image_url === "" ||
        req.body.profile_image_url === "null" ||
        req.body.profile_image_url === null;

      const isLicenseRemoved =
        req.body.remove_license_document === "true" ||
        req.body.remove_license_document === true ||
        req.body.license_document_url === "" ||
        req.body.license_document_url === "null" ||
        req.body.license_document_url === null;

      let finalImage: string | null | undefined = undefined;
      if (profileImageUrl && !isImageRemoved) {
        finalImage = profileImageUrl;
      } else if (isImageRemoved) {
        finalImage = null;
      }

      let finalLicense: string | null | undefined = undefined;
      if (licenseDocumentUrl && !isLicenseRemoved) {
        finalLicense = licenseDocumentUrl;
      } else if (isLicenseRemoved) {
        finalLicense = null;
      }

      const payload: Record<string, unknown> = {
        ...req.body,
        ...(req.body.categoryId && !req.body.category_id
          ? { category_id: req.body.categoryId }
          : {}),
        ...(finalImage !== undefined ? { profile_image_url: finalImage } : {}),
        ...(finalLicense !== undefined ? { license_document_url: finalLicense } : {}),
        ...(socialMedia !== undefined ? { social_media: socialMedia } : {}),
      };

      delete payload.remove_profile_image;
      delete payload.remove_license_document;

      const dto = await validateContentDto(UpdateProfessionalProfileDto, payload);
      const profile = await professionalProfileService.update(id, dto, req.user);

      res.status(200).json({
        success: true,
        data: profile,
        message: "Professional profile updated successfully",
      });
    } catch (error) {
      cleanupUploadedFiles(req);
      next(error);
    }
  }

  async updateStatus(
    req: AuthRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      if (!req.user) {
        throw new AppError(401, "Unauthorized");
      }

      const id = contentResourceId(req);
      const dto = await validateContentDto(UpdateProfessionalStatusDto, req.body);
      const profile = await professionalProfileService.updateStatus(
        id,
        dto.status,
        req.user
      );

      res.status(200).json({
        success: true,
        data: profile,
        message: "Professional profile status updated successfully",
      });
    } catch (error) {
      next(error);
    }
  }

  async updateFeatured(
    req: AuthRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      if (!req.user) {
        throw new AppError(401, "Unauthorized");
      }

      const id = contentResourceId(req);
      const dto = await validateContentDto(UpdateProfessionalFeaturedDto, req.body);
      const profile = await professionalProfileService.updateFeatured(
        id,
        dto.is_featured,
        req.user
      );

      res.status(200).json({
        success: true,
        data: profile,
        message: "Professional profile featured status updated successfully",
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
      await professionalProfileService.remove(id, req.user);

      res.status(200).json({
        success: true,
        message: "Professional profile deleted successfully",
      });
    } catch (error) {
      next(error);
    }
  }

  async getSocialMedia(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const id = contentResourceId(req);
      const data = await socialMediaService.findByOwner(
        id,
        SocialMediaOwnerType.PROFESSIONAL
      );
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async addOrUpdateSocialMedia(
    req: AuthRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      if (!req.user) {
        throw new AppError(401, "Unauthorized");
      }

      const id = contentResourceId(req);
      const dto = await validateContentDto(UpsertOwnerSocialMediaDto, req.body);
      const data = await socialMediaService.upsertForOwner(
        id,
        SocialMediaOwnerType.PROFESSIONAL,
        dto.platform,
        dto.link,
        req.user
      );

      res.status(200).json({
        success: true,
        data,
        message: "Social media link updated successfully",
      });
    } catch (error) {
      next(error);
    }
  }

  async removeSocialMedia(
    req: AuthRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      if (!req.user) {
        throw new AppError(401, "Unauthorized");
      }

      const id = contentResourceId(req);
      const rawPlatform = req.params.platform as string;
      const platform = rawPlatform?.trim().toLowerCase() as SocialPlatform;

      if (!platform || !Object.values(SocialPlatform).includes(platform)) {
        res.status(400).json({
          success: false,
          message: `Invalid social platform: ${rawPlatform}`,
        });
        return;
      }

      await socialMediaService.removeByOwnerAndPlatform(
        id,
        SocialMediaOwnerType.PROFESSIONAL,
        platform,
        req.user
      );

      res.status(200).json({
        success: true,
        message: "Social media link removed successfully",
      });
    } catch (error) {
      next(error);
    }
  }
}

export const professionalProfileController = new ProfessionalProfileController();
