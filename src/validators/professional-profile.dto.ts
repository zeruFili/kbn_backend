import { Transform } from "class-transformer";
import {
  IsString,
  IsOptional,
  IsEmail,
  IsBoolean,
  IsEnum,
  IsUUID,
  IsArray,
  IsInt,
  Min,
  Max,
  Length,
} from "class-validator";
import { ProfessionalStatus } from "../enums/professional-status.enum";

function transformStringArray(value: unknown): unknown {
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) {
        return parsed.map((item) => String(item).trim()).filter(Boolean);
      }
    } catch {
      // Fall back to comma-separated parsing
    }
    return value
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean);
  }
  return value;
}

function transformBoolean(value: unknown): unknown {
  if (value === "true" || value === true) return true;
  if (value === "false" || value === false) return false;
  return value;
}

export class CreateProfessionalProfileDto {
  @IsOptional()
  @IsUUID()
  user_id?: string;

  @IsUUID()
  category_id: string;

  @IsString()
  @Length(1, 150)
  professional_title: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @Transform(({ value }) =>
    value === "" || value === null || value === undefined
      ? undefined
      : Number(value)
  )
  @IsInt()
  @Min(0)
  @Max(100)
  years_of_experience?: number;

  @IsOptional()
  @Transform(({ value }) => transformStringArray(value))
  @IsArray()
  @IsString({ each: true })
  educational_background?: string[];

  @IsOptional()
  @IsString()
  license_document_url?: string;

  @IsOptional()
  @IsString()
  profile_image_url?: string;

  @IsOptional()
  @IsString()
  @Length(1, 30)
  phone_number?: string;

  @IsOptional()
  @IsEmail()
  @Length(1, 255)
  email?: string;

  @IsOptional()
  @IsString()
  @Length(1, 255)
  website?: string;

  @IsOptional()
  @IsString()
  @Length(1, 255)
  location?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === "string" ? value.trim().toLowerCase() : value
  )
  @IsEnum(ProfessionalStatus)
  status?: ProfessionalStatus;

  @IsOptional()
  @Transform(({ value }) => transformBoolean(value))
  @IsBoolean()
  is_featured?: boolean;
}

export class UpdateProfessionalProfileDto {
  @IsOptional()
  @IsUUID()
  category_id?: string;

  @IsOptional()
  @IsString()
  @Length(1, 150)
  professional_title?: string;

  @IsOptional()
  @IsString()
  description?: string | null;

  @IsOptional()
  @Transform(({ value }) =>
    value === "" || value === null
      ? null
      : value === undefined
      ? undefined
      : Number(value)
  )
  @IsInt()
  @Min(0)
  @Max(100)
  years_of_experience?: number | null;

  @IsOptional()
  @Transform(({ value }) =>
    value === null ? null : transformStringArray(value)
  )
  @IsArray()
  @IsString({ each: true })
  educational_background?: string[] | null;

  @IsOptional()
  @IsString()
  license_document_url?: string | null;

  @IsOptional()
  @IsString()
  profile_image_url?: string | null;

  @IsOptional()
  @IsString()
  @Length(1, 30)
  phone_number?: string | null;

  @IsOptional()
  @IsEmail()
  @Length(1, 255)
  email?: string | null;

  @IsOptional()
  @IsString()
  @Length(1, 255)
  website?: string | null;

  @IsOptional()
  @IsString()
  @Length(1, 255)
  location?: string | null;

  @IsOptional()
  @IsString()
  address?: string | null;

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === "string" ? value.trim().toLowerCase() : value
  )
  @IsEnum(ProfessionalStatus)
  status?: ProfessionalStatus;

  @IsOptional()
  @Transform(({ value }) => transformBoolean(value))
  @IsBoolean()
  is_featured?: boolean;
}

export class UpdateProfessionalStatusDto {
  @Transform(({ value }) =>
    typeof value === "string" ? value.trim().toLowerCase() : value
  )
  @IsEnum(ProfessionalStatus)
  status: ProfessionalStatus;
}

export class UpdateProfessionalFeaturedDto {
  @Transform(({ value }) => transformBoolean(value))
  @IsBoolean()
  is_featured: boolean;
}
