import { AppDataSource } from "../config/data-source";
import { ProfessionalProfile } from "../entities/professional-profile.entity";
import { User } from "../entities/User";
import { Category } from "../entities/category";
import { SocialMedia } from "../entities/social-media.entity";
import { CategoryType } from "../enums/category-type.enum";
import { ProfessionalStatus } from "../enums/professional-status.enum";
import { SocialMediaOwnerType } from "../enums/social-media-owner-type.enum";
import { UserRole } from "../enums/user-role.enum";
import { AppError } from "../middlewares/error.middleware";
import { deleteFile } from "../utils/upload.utils";
import {
  CreateProfessionalProfileDto,
  UpdateProfessionalProfileDto,
} from "../validators/professional-profile.dto";

export interface ProfessionalFilterOptions {
  page?: number;
  limit?: number;
  search?: string;
  category_id?: string;
  status?: ProfessionalStatus;
  is_featured?: boolean;
  user_id?: string;
  sort_by?: "created_at" | "professional_title" | "years_of_experience" | "updated_at";
  sort_order?: "ASC" | "DESC";
}

export interface ProfessionalCurrentUserContext {
  id?: string;
  role?: UserRole;
  email?: string;
}

export type ProfessionalProfileWithSocialMedia = ProfessionalProfile & {
  social_media?: SocialMedia[];
};

export interface PaginatedProfessionalsResult {
  data: ProfessionalProfileWithSocialMedia[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

const repo = () => AppDataSource.getRepository(ProfessionalProfile);
const userRepo = () => AppDataSource.getRepository(User);
const categoryRepo = () => AppDataSource.getRepository(Category);
const socialMediaRepo = () => AppDataSource.getRepository(SocialMedia);

export class ProfessionalProfileService {
  private async validateProfessionalCategory(categoryId: string): Promise<Category> {
    const category = await categoryRepo().findOne({ where: { id: categoryId } });
    if (!category) {
      throw new AppError(400, "Invalid category ID: category does not exist");
    }
    if (category.type !== CategoryType.PROFESSIONAL) {
      throw new AppError(
        400,
        "Invalid category: selected category must be of type 'professional'"
      );
    }
    if (!category.is_active) {
      throw new AppError(400, "Invalid category: selected category is inactive");
    }
    return category;
  }

  private async attachSocialMedia(
    profiles: ProfessionalProfile[]
  ): Promise<ProfessionalProfileWithSocialMedia[]> {
    if (profiles.length === 0) return [];
    const ownerIds = profiles.map((p) => p.id);
    const socialMediaRows = await socialMediaRepo()
      .createQueryBuilder("sm")
      .where("sm.owner_id IN (:...ownerIds)", { ownerIds })
      .andWhere("sm.owner_type = :ownerType", {
        ownerType: SocialMediaOwnerType.PROFESSIONAL,
      })
      .orderBy("sm.created_at", "ASC")
      .getMany();

    const byOwner = new Map<string, SocialMedia[]>();
    for (const row of socialMediaRows) {
      const list = byOwner.get(row.owner_id) ?? [];
      list.push(row);
      byOwner.set(row.owner_id, list);
    }

    return profiles.map((profile) => ({
      ...profile,
      social_media: byOwner.get(profile.id) ?? [],
    }));
  }

  async findAll(
    options: ProfessionalFilterOptions = {},
    currentUser?: ProfessionalCurrentUserContext
  ): Promise<PaginatedProfessionalsResult> {
    const page = options.page && options.page > 0 ? options.page : 1;
    const limit = options.limit && options.limit > 0 ? options.limit : 20;
    const sortBy = options.sort_by || "created_at";
    const sortOrder = options.sort_order || "DESC";

    const qb = repo()
      .createQueryBuilder("profile")
      .leftJoinAndSelect("profile.user", "user")
      .leftJoinAndSelect("profile.category", "category");

    const isAdmin = currentUser?.role === UserRole.Admin;

    if (!isAdmin) {
      qb.andWhere("profile.status IN (:...visibleStatuses)", {
        visibleStatuses: [ProfessionalStatus.ACTIVE, ProfessionalStatus.APPROVED],
      });
    } else if (options.status) {
      qb.andWhere("profile.status = :status", { status: options.status });
    }

    if (options.search) {
      qb.andWhere(
        "(profile.professional_title ILIKE :search OR profile.description ILIKE :search OR profile.location ILIKE :search OR profile.address ILIKE :search OR profile.email ILIKE :search OR user.full_name ILIKE :search OR category.name ILIKE :search)",
        { search: `%${options.search}%` }
      );
    }

    if (options.category_id) {
      qb.andWhere("profile.category_id = :categoryId", {
        categoryId: options.category_id,
      });
    }

    if (options.is_featured !== undefined) {
      qb.andWhere("profile.is_featured = :isFeatured", {
        isFeatured: options.is_featured,
      });
    }

    if (options.user_id) {
      qb.andWhere("profile.user_id = :userId", { userId: options.user_id });
    }

    const validSortColumns = [
      "created_at",
      "professional_title",
      "years_of_experience",
      "updated_at",
    ];
    const safeSortBy = validSortColumns.includes(sortBy) ? sortBy : "created_at";
    qb.orderBy(`profile.${safeSortBy}`, sortOrder === "ASC" ? "ASC" : "DESC");

    const total = await qb.getCount();
    const profiles = await qb.skip((page - 1) * limit).take(limit).getMany();
    const data = await this.attachSocialMedia(profiles);

    return {
      data,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  async findById(id: string): Promise<ProfessionalProfileWithSocialMedia> {
    const profile = await repo().findOne({
      where: { id },
      relations: ["user", "category"],
    });

    if (!profile) {
      throw new AppError(404, "Professional profile not found");
    }

    const socialMedia = await socialMediaRepo().find({
      where: {
        owner_id: profile.id,
        owner_type: SocialMediaOwnerType.PROFESSIONAL,
      },
      order: { created_at: "ASC" },
    });

    return { ...profile, social_media: socialMedia };
  }

  async findByUserId(userId: string): Promise<ProfessionalProfileWithSocialMedia | null> {
    const profile = await repo().findOne({
      where: { user_id: userId },
      relations: ["user", "category"],
    });

    if (!profile) {
      return null;
    }

    const socialMedia = await socialMediaRepo().find({
      where: {
        owner_id: profile.id,
        owner_type: SocialMediaOwnerType.PROFESSIONAL,
      },
      order: { created_at: "ASC" },
    });

    return { ...profile, social_media: socialMedia };
  }

  async create(
    dto: CreateProfessionalProfileDto,
    currentUser: ProfessionalCurrentUserContext
  ): Promise<ProfessionalProfileWithSocialMedia> {
    if (!currentUser?.id) {
      throw new AppError(401, "Unauthorized");
    }

    const isAdmin = currentUser.role === UserRole.Admin;
    const targetUserId = dto.user_id ?? currentUser.id;

    if (dto.user_id && dto.user_id !== currentUser.id && !isAdmin) {
      throw new AppError(
        403,
        "Forbidden: You can only create a professional profile for your own account"
      );
    }

    if (dto.status !== undefined && !isAdmin) {
      throw new AppError(
        403,
        "Forbidden: Only administrators can set professional profile status"
      );
    }

    if (dto.is_featured !== undefined && !isAdmin) {
      throw new AppError(
        403,
        "Forbidden: Only administrators can feature a professional profile"
      );
    }

    const user = await userRepo().findOne({ where: { id: targetUserId } });
    if (!user) {
      throw new AppError(404, "User not found");
    }

    const existingProfile = await repo().findOne({
      where: { user_id: targetUserId },
    });
    if (existingProfile) {
      throw new AppError(409, "User already has a professional profile");
    }

    await this.validateProfessionalCategory(dto.category_id);

    const {
      user_id: _u,
      status: dtoStatus,
      is_featured: dtoFeatured,
      social_media,
      ...profileData
    } = dto;

    const profile = repo().create({
      ...profileData,
      user_id: targetUserId,
      status: isAdmin && dtoStatus ? dtoStatus : ProfessionalStatus.ACTIVE,
      is_featured: isAdmin && dtoFeatured !== undefined ? dtoFeatured : false,
    });

    const saved = await repo().save(profile);

    if (social_media && social_media.length > 0) {
      const deduped = Array.from(
        new Map(
          social_media
            .filter((sm) => sm.link && sm.link.trim())
            .map((sm) => [sm.platform, sm.link.trim()])
        ).entries()
      );
      if (deduped.length > 0) {
        const smEntities = deduped.map(([platform, link]) =>
          socialMediaRepo().create({
            owner_id: saved.id,
            owner_type: SocialMediaOwnerType.PROFESSIONAL,
            platform,
            link,
            created_by: currentUser.id ?? null,
          })
        );
        await socialMediaRepo().save(smEntities);
      }
    }

    return this.findById(saved.id);
  }

  async update(
    id: string,
    dto: UpdateProfessionalProfileDto,
    currentUser: ProfessionalCurrentUserContext
  ): Promise<ProfessionalProfileWithSocialMedia> {
    if (!currentUser?.id) {
      throw new AppError(401, "Unauthorized");
    }

    const profile = await repo().findOne({
      where: { id },
      relations: ["user", "category"],
    });
    if (!profile) {
      throw new AppError(404, "Professional profile not found");
    }

    const isAdmin = currentUser.role === UserRole.Admin;
    if (!isAdmin && profile.user_id !== currentUser.id) {
      throw new AppError(
        403,
        "Forbidden: You are not authorized to update this professional profile"
      );
    }

    if (dto.status !== undefined && !isAdmin) {
      throw new AppError(
        403,
        "Forbidden: Only administrators can modify professional profile status"
      );
    }

    if (dto.is_featured !== undefined && !isAdmin) {
      throw new AppError(
        403,
        "Forbidden: Only administrators can modify featured status"
      );
    }

    if (dto.category_id && dto.category_id !== profile.category_id) {
      await this.validateProfessionalCategory(dto.category_id);
    }

    const prevLicense = profile.license_document_url;
    const prevImage = profile.profile_image_url;

    const {
      status: dtoStatus,
      is_featured: dtoFeatured,
      social_media,
      ...editableData
    } = dto;
    Object.assign(profile, editableData);

    if (isAdmin && dtoStatus !== undefined) {
      profile.status = dtoStatus;
    }
    if (isAdmin && dtoFeatured !== undefined) {
      profile.is_featured = dtoFeatured;
    }
    profile.updated_at = new Date();

    const saved = await repo().save(profile);

    if (social_media !== undefined) {
      await socialMediaRepo().delete({
        owner_id: id,
        owner_type: SocialMediaOwnerType.PROFESSIONAL,
      });
      const deduped = Array.from(
        new Map(
          social_media
            .filter((sm) => sm.link && sm.link.trim())
            .map((sm) => [sm.platform, sm.link.trim()])
        ).entries()
      );
      if (deduped.length > 0) {
        const smEntities = deduped.map(([platform, link]) =>
          socialMediaRepo().create({
            owner_id: id,
            owner_type: SocialMediaOwnerType.PROFESSIONAL,
            platform,
            link,
            created_by: currentUser.id ?? null,
          })
        );
        await socialMediaRepo().save(smEntities);
      }
    }

    if (
      dto.license_document_url !== undefined &&
      prevLicense &&
      prevLicense !== dto.license_document_url
    ) {
      deleteFile(prevLicense);
    }

    if (
      dto.profile_image_url !== undefined &&
      prevImage &&
      prevImage !== dto.profile_image_url
    ) {
      deleteFile(prevImage);
    }

    return this.findById(saved.id);
  }

  async updateStatus(
    id: string,
    status: ProfessionalStatus,
    currentUser: ProfessionalCurrentUserContext
  ): Promise<ProfessionalProfileWithSocialMedia> {
    if (!currentUser?.id || currentUser.role !== UserRole.Admin) {
      throw new AppError(
        403,
        "Forbidden: Only administrators can update professional profile status"
      );
    }

    const profile = await repo().findOne({ where: { id } });
    if (!profile) {
      throw new AppError(404, "Professional profile not found");
    }

    profile.status = status;
    profile.updated_at = new Date();
    await repo().save(profile);

    return this.findById(id);
  }

  async updateFeatured(
    id: string,
    isFeatured: boolean,
    currentUser: ProfessionalCurrentUserContext
  ): Promise<ProfessionalProfileWithSocialMedia> {
    if (!currentUser?.id || currentUser.role !== UserRole.Admin) {
      throw new AppError(
        403,
        "Forbidden: Only administrators can feature or unfeature a professional profile"
      );
    }

    const profile = await repo().findOne({ where: { id } });
    if (!profile) {
      throw new AppError(404, "Professional profile not found");
    }

    profile.is_featured = isFeatured;
    profile.updated_at = new Date();
    await repo().save(profile);

    return this.findById(id);
  }

  async remove(
    id: string,
    currentUser: ProfessionalCurrentUserContext
  ): Promise<void> {
    if (!currentUser?.id) {
      throw new AppError(401, "Unauthorized");
    }

    const profile = await repo().findOne({ where: { id } });
    if (!profile) {
      throw new AppError(404, "Professional profile not found");
    }

    if (currentUser.role !== UserRole.Admin && profile.user_id !== currentUser.id) {
      throw new AppError(
        403,
        "Forbidden: You are not authorized to delete this professional profile"
      );
    }

    if (profile.license_document_url) {
      deleteFile(profile.license_document_url);
    }
    if (profile.profile_image_url) {
      deleteFile(profile.profile_image_url);
    }

    await socialMediaRepo().delete({
      owner_id: id,
      owner_type: SocialMediaOwnerType.PROFESSIONAL,
    });
    await repo().delete(id);
  }
}

export const professionalProfileService = new ProfessionalProfileService();
