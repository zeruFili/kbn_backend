import {
  Entity,
  PrimaryColumn,
  Column,
  CreateDateColumn,
  Index,
  UpdateDateColumn,
} from "typeorm";
import { SocialPlatform } from "../enums/social-platform.enum";
import { SocialMediaOwnerType } from "../enums/social-media-owner-type.enum";

@Entity("social_media")
@Index("IDX_social_media_owner_platform", ["owner_id", "owner_type", "platform"], {
  unique: true,
})
@Index("IDX_social_media_owner", ["owner_id", "owner_type"])
export class SocialMedia {
  @PrimaryColumn({ type: "uuid", default: () => "gen_random_uuid()" })
  id: string;

  @Column({ type: "uuid" })
  owner_id: string;

  @Column({
    type: "enum",
    enum: SocialMediaOwnerType,
  })
  owner_type: SocialMediaOwnerType;

  @Column({ type: "enum", enum: SocialPlatform })
  platform: SocialPlatform;

  @Column({ type: "varchar", length: 255 })
  link: string;

  @CreateDateColumn({ type: "timestamptz", default: () => "NOW()" })
  created_at: Date;

  @UpdateDateColumn({ type: "timestamptz", nullable: true })
  updated_at?: Date | null;

  @Column({ type: "uuid", nullable: true })
  created_by?: string | null;
}
