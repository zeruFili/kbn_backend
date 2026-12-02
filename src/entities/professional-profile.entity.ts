import {
  Entity,
  PrimaryColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  OneToOne,
  ManyToOne,
  JoinColumn,
} from "typeorm";
import { User } from "./User";
import { Category } from "./category";
import { ProfessionalStatus } from "../enums/professional-status.enum";

@Entity("professional_profile")
export class ProfessionalProfile {
  @PrimaryColumn({ type: "uuid", default: () => "gen_random_uuid()" })
  id: string;

  @Index("IDX_professional_profile_user_id", { unique: true })
  @Column({ type: "uuid", unique: true })
  user_id: string;

  @OneToOne(() => User, (user) => user.professionalProfile, { onDelete: "CASCADE" })
  @JoinColumn({ name: "user_id" })
  user: User;

  @Index("IDX_professional_profile_category_id")
  @Column({ type: "uuid" })
  category_id: string;

  @ManyToOne(() => Category, (category) => category.professionalProfiles, {
    onDelete: "RESTRICT",
  })
  @JoinColumn({ name: "category_id" })
  category: Category;

  @Column({ type: "varchar", length: 150 })
  professional_title: string;

  @Column({ type: "text", nullable: true })
  description?: string | null;

  @Column({ type: "integer", nullable: true })
  years_of_experience?: number | null;

  @Column({ type: "text", array: true, nullable: true })
  educational_background?: string[] | null;

  @Column({ type: "text", nullable: true })
  license_document_url?: string | null;

  @Column({ type: "text", nullable: true })
  profile_image_url?: string | null;

  @Column({ type: "varchar", length: 30, nullable: true })
  phone_number?: string | null;

  @Column({ type: "varchar", length: 255, nullable: true })
  email?: string | null;

  @Column({ type: "varchar", length: 255, nullable: true })
  website?: string | null;

  @Column({ type: "varchar", length: 255, nullable: true })
  location?: string | null;

  @Column({ type: "text", nullable: true })
  address?: string | null;

  @Index("IDX_professional_profile_status")
  @Column({
    type: "enum",
    enum: ProfessionalStatus,
    default: ProfessionalStatus.ACTIVE,
  })
  status: ProfessionalStatus;

  @Index("IDX_professional_profile_is_featured")
  @Column({ type: "boolean", default: false })
  is_featured: boolean;

  @CreateDateColumn({ type: "timestamptz", default: () => "NOW()" })
  created_at: Date;

  @UpdateDateColumn({ type: "timestamptz", nullable: true })
  updated_at?: Date | null;
}
