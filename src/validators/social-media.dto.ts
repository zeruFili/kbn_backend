import { Transform } from "class-transformer";
import { IsString, IsOptional, IsEnum, IsUUID, Length } from "class-validator";
import { SocialPlatform } from "../enums/social-platform.enum";
import { SocialMediaOwnerType } from "../enums/social-media-owner-type.enum";

export class CreateSocialMediaDto {
  @IsUUID()
  owner_id: string;

  @Transform(({ value }) =>
    typeof value === "string" ? value.trim().toLowerCase() : value
  )
  @IsEnum(SocialMediaOwnerType)
  owner_type: SocialMediaOwnerType;

  @Transform(({ value }) =>
    typeof value === "string" ? value.trim().toLowerCase() : value
  )
  @IsEnum(SocialPlatform)
  platform: SocialPlatform;

  @IsString()
  @Length(1, 255)
  link: string;
}

export class UpdateSocialMediaDto {
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === "string" ? value.trim().toLowerCase() : value
  )
  @IsEnum(SocialPlatform)
  platform?: SocialPlatform;

  @IsOptional()
  @IsString()
  @Length(1, 255)
  link?: string;
}

export class UpsertOwnerSocialMediaDto {
  @Transform(({ value }) =>
    typeof value === "string" ? value.trim().toLowerCase() : value
  )
  @IsEnum(SocialPlatform)
  platform: SocialPlatform;

  @IsString()
  @Length(1, 255)
  link: string;
}
