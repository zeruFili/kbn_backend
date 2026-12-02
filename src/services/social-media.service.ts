import { AppDataSource } from "../config/data-source";
import { SocialMedia } from "../entities/social-media.entity";
import { User } from "../entities/User";
import { Company } from "../entities/company";
import { ProfessionalProfile } from "../entities/professional-profile.entity";
import { SocialMediaOwnerType } from "../enums/social-media-owner-type.enum";
import { SocialPlatform } from "../enums/social-platform.enum";
import { UserRole } from "../enums/user-role.enum";
import { AppError } from "../middlewares/error.middleware";
import {
  CreateSocialMediaDto,
  UpdateSocialMediaDto,
} from "../validators/social-media.dto";

export interface SocialMediaFilterOptions {
  owner_id?: string;
  owner_type?: SocialMediaOwnerType;
  platform?: SocialPlatform;
}

export interface SocialMediaUserContext {
  id?: string;
  role?: UserRole;
}

const repo = () => AppDataSource.getRepository(SocialMedia);
const userRepo = () => AppDataSource.getRepository(User);
const companyRepo = () => AppDataSource.getRepository(Company);
const professionalRepo = () => AppDataSource.getRepository(ProfessionalProfile);

export class SocialMediaService {
  /**
   * Validates that the referenced owner exists and, for mutating operations,
   * that the authenticated user is authorized to manage the owner's social media.
   */
  async validateOwnerAndAuthorization(
    ownerId: string,
    ownerType: SocialMediaOwnerType,
    currentUser?: SocialMediaUserContext,
    requireWriteAuth = true
  ): Promise<void> {
    if (requireWriteAuth && !currentUser?.id) {
      throw new AppError(401, "Unauthorized");
    }

    const isAdmin = currentUser?.role === UserRole.Admin;

    switch (ownerType) {
      case SocialMediaOwnerType.USER: {
        const user = await userRepo().findOne({ where: { id: ownerId } });
        if (!user) {
          throw new AppError(404, "Owner user not found");
        }
        if (requireWriteAuth && !isAdmin && user.id !== currentUser?.id) {
          throw new AppError(
            403,
            "Forbidden: You are not authorized to manage social media for this user"
          );
        }
        return;
      }

      case SocialMediaOwnerType.COMPANY: {
        const company = await companyRepo().findOne({ where: { id: ownerId } });
        if (!company) {
          throw new AppError(404, "Owner company not found");
        }
        if (
          requireWriteAuth &&
          !isAdmin &&
          company.created_by !== currentUser?.id
        ) {
          throw new AppError(
            403,
            "Forbidden: You are not authorized to manage social media for this company"
          );
        }
        return;
      }

      case SocialMediaOwnerType.PROFESSIONAL: {
        const profile = await professionalRepo().findOne({
          where: { id: ownerId },
        });
        if (!profile) {
          throw new AppError(404, "Owner professional profile not found");
        }
        if (
          requireWriteAuth &&
          !isAdmin &&
          profile.user_id !== currentUser?.id
        ) {
          throw new AppError(
            403,
            "Forbidden: You are not authorized to manage social media for this professional profile"
          );
        }
        return;
      }

      default:
        throw new AppError(400, `Invalid social media owner type: ${ownerType}`);
    }
  }

  async findAll(options: SocialMediaFilterOptions = {}): Promise<SocialMedia[]> {
    const where: Partial<Pick<SocialMedia, "owner_id" | "owner_type" | "platform">> = {};
    if (options.owner_id) where.owner_id = options.owner_id;
    if (options.owner_type) where.owner_type = options.owner_type;
    if (options.platform) where.platform = options.platform;

    return repo().find({
      where,
      order: { created_at: "ASC" },
    });
  }

  async findByOwner(
    ownerId: string,
    ownerType: SocialMediaOwnerType
  ): Promise<SocialMedia[]> {
    await this.validateOwnerAndAuthorization(ownerId, ownerType, undefined, false);
    return repo().find({
      where: { owner_id: ownerId, owner_type: ownerType },
      order: { created_at: "ASC" },
    });
  }

  async findById(id: string): Promise<SocialMedia> {
    const record = await repo().findOne({ where: { id } });
    if (!record) {
      throw new AppError(404, "Social media record not found");
    }
    return record;
  }

  async create(
    dto: CreateSocialMediaDto,
    currentUser: SocialMediaUserContext
  ): Promise<SocialMedia> {
    await this.validateOwnerAndAuthorization(
      dto.owner_id,
      dto.owner_type,
      currentUser,
      true
    );

    const existing = await repo().findOne({
      where: {
        owner_id: dto.owner_id,
        owner_type: dto.owner_type,
        platform: dto.platform,
      },
    });

    if (existing) {
      throw new AppError(
        409,
        `Social media account for platform '${dto.platform}' already exists for this owner`
      );
    }

    const record = repo().create({
      owner_id: dto.owner_id,
      owner_type: dto.owner_type,
      platform: dto.platform,
      link: dto.link.trim(),
      created_by: currentUser.id ?? null,
    });

    return repo().save(record);
  }

  async upsertForOwner(
    ownerId: string,
    ownerType: SocialMediaOwnerType,
    platform: SocialPlatform,
    link: string,
    currentUser: SocialMediaUserContext
  ): Promise<SocialMedia> {
    await this.validateOwnerAndAuthorization(ownerId, ownerType, currentUser, true);

    let record = await repo().findOne({
      where: { owner_id: ownerId, owner_type: ownerType, platform },
    });

    if (record) {
      record.link = link.trim();
      record.updated_at = new Date();
    } else {
      record = repo().create({
        owner_id: ownerId,
        owner_type: ownerType,
        platform,
        link: link.trim(),
        created_by: currentUser.id ?? null,
      });
    }

    return repo().save(record);
  }

  async update(
    id: string,
    dto: UpdateSocialMediaDto,
    currentUser: SocialMediaUserContext
  ): Promise<SocialMedia> {
    const record = await this.findById(id);

    await this.validateOwnerAndAuthorization(
      record.owner_id,
      record.owner_type,
      currentUser,
      true
    );

    if (dto.platform && dto.platform !== record.platform) {
      const duplicate = await repo().findOne({
        where: {
          owner_id: record.owner_id,
          owner_type: record.owner_type,
          platform: dto.platform,
        },
      });
      if (duplicate) {
        throw new AppError(
          409,
          `Social media account for platform '${dto.platform}' already exists for this owner`
        );
      }
      record.platform = dto.platform;
    }

    if (dto.link !== undefined) {
      record.link = dto.link.trim();
    }

    record.updated_at = new Date();
    return repo().save(record);
  }

  async remove(id: string, currentUser: SocialMediaUserContext): Promise<void> {
    const record = await this.findById(id);

    await this.validateOwnerAndAuthorization(
      record.owner_id,
      record.owner_type,
      currentUser,
      true
    );

    await repo().delete(id);
  }

  async removeByOwnerAndPlatform(
    ownerId: string,
    ownerType: SocialMediaOwnerType,
    platform: SocialPlatform,
    currentUser: SocialMediaUserContext
  ): Promise<void> {
    await this.validateOwnerAndAuthorization(ownerId, ownerType, currentUser, true);

    const record = await repo().findOne({
      where: { owner_id: ownerId, owner_type: ownerType, platform },
    });

    if (!record) {
      throw new AppError(404, "Social media record not found for this platform");
    }

    await repo().delete(record.id);
  }
}

export const socialMediaService = new SocialMediaService();
