import {
  Entity,
  PrimaryColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from "typeorm";
import { ProfessionalProfile } from "./professional-profile.entity";

@Entity("featured_professionals")
export class FeaturedProfessional {
  @PrimaryColumn({ type: "uuid", default: () => "gen_random_uuid()" })
  id: string;

  @Index("IDX_featured_professional_professional_id", { unique: true })
  @Column({ name: "professional_id", type: "uuid" })
  professional_id: string;

  @ManyToOne(() => ProfessionalProfile, { onDelete: "CASCADE" })
  @JoinColumn({ name: "professional_id" })
  professional: ProfessionalProfile;

  @Column({ name: "display_order", type: "int", default: 1 })
  display_order: number;

  @CreateDateColumn({ type: "timestamptz", default: () => "NOW()" })
  created_at: Date;

  @UpdateDateColumn({ type: "timestamptz", nullable: true })
  updated_at: Date;
}
