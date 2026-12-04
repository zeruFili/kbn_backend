import fs from "fs";
import https from "https";
import path from "path";
import { URL } from "url";
import { AppDataSource } from "../config/data-source";
import { Payment } from "../entities/payment";
import { User } from "../entities/User";
import { RolePayment } from "../entities/role-payment";
import { MembershipCategory } from "../entities/membership-category.entity";
import { PaymentStatus } from "../enums/payment-status.enum";
import { UserRole } from "../enums/user-role.enum";
import { UserStatus } from "../enums/user-status.enum";
import { AppError } from "../middlewares/error.middleware";
import { deleteFile } from "../utils/upload.utils";
import { UpdatePaymentDto } from "../validators/payment.dto";
import { bankResponseService, BankVerificationResult } from "./bank-response.service";
import {
  resolveMembershipCategory,
  getMembershipCategoryAmount,
  getMembershipCategoryLabel,
} from "../constants/membership-categories";

export interface VerifyReceiptOptions {
  membershipCategory?: string | null;
  membershipCategoryId?: string | null;
  expectedAmount?: number | null;
  provider?: string | null;
  billingCycle?: string | null;
}

type VerificationPayload = Record<string, unknown>;

type VerificationData = {
  url: string;
  provider: string;
  reference: string;
  date: Date;
  time: string;
  amount: string;
  expirationDate: Date | null;
};

type VerificationResponse = {
  statusCode: number;
  body: VerificationPayload | null;
};

export type VerifyPaymentResult =
  | {
    verified: true;
    duplicate: false;
    payment: Payment;
    message: string;
  }
  | {
    verified: true;
    duplicate: true;
    message: string;
    existing_payment_id: string;
  }
  | {
    verified: false;
    payment: Payment;
    message: string;
    reason: string;
  };

export interface PaymentListOptions {
  page?: number;
  limit?: number;
  date?: string;
  day?: number;
  dateFrom?: string;
  dateTo?: string;
  month?: number | string;
  year?: number;
  userId?: string;
  userName?: string;
  status?: PaymentStatus | PaymentStatus[] | string | string[];
  membershipCategory?: string;
  membership_category?: string;
  expired?: boolean | string;
  expirationFrom?: string;
  expirationTo?: string;
}

export interface PaginatedPayments {
  data: Payment[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

const repo = () => AppDataSource.getRepository(Payment);
const userRepo = () => AppDataSource.getRepository(User);
const rolePaymentRepo = () => AppDataSource.getRepository(RolePayment);

const MONTH_NAMES: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function parseDateString(value: string): string | null {
  const trimmed = value.trim();
  const ymdMatch = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/);
  if (ymdMatch) {
    const [, year, month, day] = ymdMatch;
    const y = Number(year);
    const m = Number(month);
    const d = Number(day);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
  }

  const dmyMatch = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:[T\s].*)?$/);
  if (dmyMatch) {
    const [, day, month, year] = dmyMatch;
    const y = Number(year);
    const m = Number(month);
    const d = Number(day);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
  }

  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    const y = parsed.getUTCFullYear();
    const m = String(parsed.getUTCMonth() + 1).padStart(2, "0");
    const d = String(parsed.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  return null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function currentTime(): string {
  return new Date().toTimeString().slice(0, 8);
}

function parseReceiptDate(value: unknown): Date {
  const raw = asString(value);
  if (!raw) return new Date();

  const dayFirst = raw.match(
    /^(\d{2})-(\d{2})-(\d{4})(?:\s+(\d{2}):(\d{2}):(\d{2}))?$/
  );
  if (dayFirst) {
    const [, day, month, year, hour = "00", minute = "00", second = "00"] = dayFirst;
    const parsed = new Date(
      Number(year),
      Number(month) - 1,
      Number(day),
      Number(hour),
      Number(minute),
      Number(second)
    );
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }

  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

function normalizeAmount(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value.toFixed(2);
  }

  if (typeof value === "string") {
    const numeric = value.replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
    if (numeric) return Number(numeric[0]).toFixed(2);
  }

  return "0.00";
}

function normalizedKey(key: string): string {
  return key.replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
}

function findReceiptField(
  receipt: Record<string, unknown>,
  predicate: (normalizedKey: string) => boolean
): unknown {
  const entry = Object.entries(receipt).find(([key, value]) => (
    value !== null && value !== undefined && predicate(normalizedKey(key))
  ));
  return entry?.[1];
}

function findReference(receipt: Record<string, unknown>, detected: Record<string, unknown> | null): string | null {
  const receiptReference = findReceiptField(receipt, (key) => (
    key.includes("reference") ||
    key.includes("transactionid") ||
    key.includes("transactionnumber") ||
    key.includes("receiptno") ||
    key.includes("receiptnumber")
  ));

  return asString(receiptReference) ?? asString(detected?.reference);
}

function findAmount(receipt: Record<string, unknown>): unknown {
  return findReceiptField(receipt, (key) => (
    key.includes("amount") ||
    key.includes("settled") ||
    key.includes("paid")
  ));
}

function findPaymentDate(receipt: Record<string, unknown>): unknown {
  return findReceiptField(receipt, (key) => (
    key.includes("date") || key.includes("datetime") || key.includes("timestamp")
  ));
}

function findExpirationDate(
  receipt: Record<string, unknown> | null,
  detected: Record<string, unknown> | null
): Date | null {
  const sources = [receipt, detected].filter(
    (s): s is Record<string, unknown> => s !== null && s !== undefined
  );
  for (const source of sources) {
    const raw = findReceiptField(source, (key) => (
      key.includes("expiration") ||
      key.includes("expiry") ||
      key.includes("expire") ||
      key.includes("validuntil") ||
      key.includes("validto") ||
      key.includes("duedate")
    ));
    if (raw) {
      const parsed = parseReceiptDate(raw);
      if (!Number.isNaN(parsed.getTime())) return parsed;
    }
  }
  return null;
}

export class PaymentService {
  async calculateExpirationDateForPayment(
    payment: Payment,
    baseDateOverride?: Date | null
  ): Promise<Date> {
    let coveredMonths = 1;
    let expectedAmount = 0;

    // 1. Check if payment has expectedAmount or membershipCategory
    if (payment.expectedAmount && Number(payment.expectedAmount) > 0) {
      expectedAmount = Number(payment.expectedAmount);
    } else if (payment.membershipCategory) {
      const catAmount = getMembershipCategoryAmount(payment.membershipCategory);
      if (catAmount) expectedAmount = catAmount;
    }

    // 2. Fallback to user membershipCategory or role payment monthly amount
    if (expectedAmount <= 0) {
      const user = await userRepo().findOne({ where: { id: payment.user_id } });
      if (user) {
        if (user.membershipCategory) {
          const userCatAmount = getMembershipCategoryAmount(user.membershipCategory);
          if (userCatAmount) expectedAmount = userCatAmount;
        }
        if (expectedAmount <= 0) {
          const rolePayment = await rolePaymentRepo().findOne({ where: { role: user.role } });
          if (rolePayment) {
            expectedAmount = Number(rolePayment.monthlyAmount);
          }
        }
      }
    }

    const actualAmount = Number(payment.amount) || 0;
    if (payment.provider?.toLowerCase() === "zelle") {
      // Zelle annual membership ($50 USD) covers 1 full year (12 months) upon admin approval.
      coveredMonths = 12;
    } else if (expectedAmount > 0 && actualAmount >= expectedAmount) {
      coveredMonths = Math.max(1, Math.floor(actualAmount / expectedAmount));
    }

    const baseDate = baseDateOverride || (payment.date ? new Date(payment.date) : new Date());
    return bankResponseService.calculateSubscriptionExpiration(baseDate, coveredMonths);
  }

  calculateDefaultExpirationDate(paymentDate: Date, months: number = 1): Date {
    return bankResponseService.calculateSubscriptionExpiration(paymentDate, months);
  }

  isPaymentValid(payment: Payment): boolean {
    if (payment.status !== PaymentStatus.ACCEPTED) return false;
    if (!payment.expirationDate) return true;
    return new Date() <= new Date(payment.expirationDate);
  }

  isPaymentExpired(payment: Payment): boolean {
    if (!payment.expirationDate) return false;
    return new Date() > new Date(payment.expirationDate);
  }

  async getUserPaymentValidity(
    userId: string,
    requester?: { id: string; role: UserRole }
  ): Promise<{
    userId: string;
    hasPayment: boolean;
    isValid: boolean;
    isExpired: boolean;
    expirationDate: Date | null;
    daysRemaining: number;
    latestPayment: Payment | null;
    hasPendingPayment?: boolean;
    latestPendingPayment?: Payment | null;
    latestAcceptedPayment?: Payment | null;
  }> {
    if (requester && requester.role !== UserRole.Admin && requester.id !== userId) {
      throw new AppError(403, "Forbidden: You can only access your own payment validity information");
    }

    const latestAcceptedPayment = await repo().findOne({
      where: { user_id: userId, status: PaymentStatus.ACCEPTED },
      relations: ["membershipCategoryEntity"],
      order: { created_at: "DESC" },
    });

    const latestAnyPayment = await repo().findOne({
      where: { user_id: userId },
      relations: ["membershipCategoryEntity"],
      order: { created_at: "DESC" },
    });

    const hasPendingPayment = Boolean(
      latestAnyPayment && latestAnyPayment.status === PaymentStatus.PENDING
    );

    if (!latestAcceptedPayment) {
      return {
        userId,
        hasPayment: Boolean(latestAnyPayment),
        isValid: false,
        isExpired: false,
        expirationDate: null,
        daysRemaining: 0,
        latestPayment: latestAnyPayment || null,
        hasPendingPayment,
        latestPendingPayment: hasPendingPayment ? latestAnyPayment : null,
      };
    }

    const now = new Date();
    const expirationDate = latestAcceptedPayment.expirationDate
      ? new Date(latestAcceptedPayment.expirationDate)
      : null;
    const isExpired = Boolean(expirationDate && now > expirationDate);
    const isValid = Boolean(!expirationDate || now <= expirationDate);

    let daysRemaining = 0;
    if (expirationDate) {
      const diffTime = expirationDate.getTime() - now.getTime();
      daysRemaining = Math.max(0, Math.ceil(diffTime / (1000 * 60 * 60 * 24)));
    }

    return {
      userId,
      hasPayment: true,
      isValid,
      isExpired,
      expirationDate,
      daysRemaining,
      hasPendingPayment,
      latestPayment: hasPendingPayment ? latestAnyPayment : latestAcceptedPayment,
      latestAcceptedPayment,
      latestPendingPayment: hasPendingPayment ? latestAnyPayment : null,
    };
  }

  async findById(
    id: string,
    requester?: { id: string; role: UserRole }
  ): Promise<Payment> {
    const payment = await repo().findOne({
      where: { id },
      relations: ["user", "membershipCategoryEntity"],
    });
    if (!payment) throw new AppError(404, "Payment not found");

    if (requester && requester.role !== UserRole.Admin && payment.user_id !== requester.id) {
      throw new AppError(403, "Forbidden: You can only access your own payment information");
    }

    return payment;
  }

  async update(
    id: string,
    dto: UpdatePaymentDto,
    currentUser?: { id: string; role: UserRole }
  ): Promise<Payment> {
    if (currentUser && currentUser.role !== UserRole.Admin) {
      throw new AppError(403, "Forbidden: Only admins can update payment information");
    }

    let payment = await repo().findOne({ where: { id } });
    if (!payment) {
      // Fallback: check if id is a user ID
      payment = await repo().findOne({
        where: { user_id: id },
        order: { created_at: "DESC" },
      });
    }
    if (!payment) throw new AppError(404, "Payment not found");

    if (dto.reference !== undefined && dto.reference !== null && dto.reference !== payment.reference) {
      const duplicate = await repo().findOne({ where: { reference: dto.reference } });
      if (duplicate && duplicate.id !== payment.id) {
        throw new AppError(409, "Payment reference already exists");
      }
    }

    const previousImage = payment.image;
    Object.assign(payment, dto);

    if (dto.membershipCategory !== undefined || dto.membership_category !== undefined) {
      const catCode = dto.membershipCategory || dto.membership_category;
      payment.membershipCategory = catCode || null;
      if (catCode) {
        const cat = await AppDataSource.getRepository(MembershipCategory).findOne({ where: { code: catCode } });
        if (cat) {
          payment.membership_category_id = cat.id;
          payment.membershipCategoryEntity = cat;
        }
      }
    }

    if (dto.expectedAmount !== undefined) {
      payment.expectedAmount = dto.expectedAmount;
    } else if (dto.expected_amount !== undefined) {
      payment.expectedAmount = dto.expected_amount;
    }

    const explicitExp = (dto.expirationDate !== undefined && dto.expirationDate !== null && String(dto.expirationDate).trim() !== "")
      ? dto.expirationDate
      : ((dto.expiration_date !== undefined && dto.expiration_date !== null && String(dto.expiration_date).trim() !== "")
        ? dto.expiration_date
        : undefined);

    const hasExplicitExp = explicitExp !== undefined;

    if (hasExplicitExp) {
      payment.expirationDate = explicitExp ? new Date(explicitExp) : null;
    } else if (payment.status === PaymentStatus.ACCEPTED) {
      // If the admin approves the payment without specifying an expiration date,
      // automatically set the default expiration date to one month after the approval date.
      const approvalDate = new Date();
      payment.expirationDate = await this.calculateExpirationDateForPayment(payment, approvalDate);
      if (!payment.expirationDate) {
        payment.expirationDate = this.calculateDefaultExpirationDate(approvalDate, 1);
      }
    }

    const saved = await repo().save(payment);

    if (previousImage && previousImage !== saved.image) {
      deleteFile(previousImage);
    }

    if (saved.status === PaymentStatus.ACCEPTED) {
      await this.activateUserOnSuccessfulPayment(saved.user_id, saved.membershipCategory, saved.membership_category_id);
    }

    return saved;
  }

  async updateUserPaymentStatus(
    userId: string,
    dto: UpdatePaymentDto,
    currentUser?: { id: string; role: UserRole }
  ): Promise<Payment> {
    if (currentUser && currentUser.role !== UserRole.Admin) {
      throw new AppError(403, "Forbidden: Only admins can update payment information");
    }

    const user = await userRepo().findOne({ where: { id: userId } });
    if (!user) {
      throw new AppError(404, "User not found");
    }

    let payment = await repo().findOne({
      where: { user_id: userId },
      order: { created_at: "DESC" },
    });

    if (!payment) {
      payment = repo().create({
        user_id: userId,
        status: dto.status || PaymentStatus.ACCEPTED,
        amount: dto.amount || "0.00",
        date: dto.date || new Date(),
        time: dto.time || new Date().toTimeString().slice(0, 8),
        provider: dto.provider || "admin_manual",
        reference: dto.reference || `MANUAL-${Date.now()}`,
        url: dto.url || null,
        image: dto.image || null,
      });
      payment = await repo().save(payment);
    }

    return this.update(payment.id, dto, currentUser);
  }

  async remove(
    id: string,
    currentUser?: { id: string; role: UserRole }
  ): Promise<void> {
    if (currentUser && currentUser.role !== UserRole.Admin) {
      throw new AppError(403, "Forbidden: Only admins can delete payment information");
    }

    const payment = await this.findById(id);
    await repo().delete(id);
    if (payment.image) {
      deleteFile(payment.image);
    }
  }

  async findAll(
    userId: string,
    role: UserRole,
    options: PaymentListOptions = {}
  ): Promise<PaginatedPayments> {
    const page = this.parsePositiveInteger(options.page, 1);
    const limit = Math.min(this.parsePositiveInteger(options.limit, 20), 100);
    const parsedDayParam = this.parseDay(options.day);
    const { exactDate, day } = this.parseExactDateOrDay(options.date, parsedDayParam);
    const dateFrom = this.parseDateFilter(options.dateFrom, "date_from");
    const dateTo = this.parseDateFilter(options.dateTo, "date_to");
    const expirationFrom = this.parseDateFilter(options.expirationFrom, "expiration_from");
    const expirationTo = this.parseDateFilter(options.expirationTo, "expiration_to");
    const month = this.parseMonth(options.month);
    const year = this.parseYear(options.year);
    const statuses = this.parseStatus(options.status);

    if (dateFrom && dateTo && dateFrom > dateTo) {
      throw new AppError(400, "date_from must be before or equal to date_to");
    }

    if (expirationFrom && expirationTo && expirationFrom > expirationTo) {
      throw new AppError(400, "expiration_from must be before or equal to expiration_to");
    }

    const query = repo().createQueryBuilder("payment")
      .leftJoinAndSelect("payment.user", "user")
      .leftJoinAndSelect("payment.membershipCategoryEntity", "membershipCategoryEntity");

    if (role !== UserRole.Admin) {
      if (options.userId && options.userId.trim() !== userId) {
        throw new AppError(403, "Forbidden: You can only access your own payment information");
      }
      query.andWhere("payment.user_id = :userId", { userId });
    } else {
      if (options.userId?.trim()) {
        query.andWhere("payment.user_id = :filterUserId", {
          filterUserId: options.userId.trim(),
        });
      }
      if (options.userName?.trim()) {
        query.andWhere("user.full_name ILIKE :userName", {
          userName: `%${options.userName.trim()}%`,
        });
      }
    }

    if (statuses && statuses.length > 0) {
      if (statuses.length === 1) {
        query.andWhere("payment.status = :status", { status: statuses[0] });
      } else {
        query.andWhere("payment.status IN (:...statuses)", { statuses });
      }
    }

    if (options.membershipCategory?.trim()) {
      query.andWhere("payment.membership_category = :membershipCategory", {
        membershipCategory: options.membershipCategory.trim(),
      });
    } else if (options.membership_category?.trim()) {
      query.andWhere("payment.membership_category = :membershipCategory", {
        membershipCategory: options.membership_category.trim(),
      });
    }

    if (exactDate) {
      query.andWhere("DATE(payment.created_at) = DATE(:exactDate)", { exactDate });
    }

    if (day !== undefined) {
      query.andWhere("EXTRACT(DAY FROM payment.created_at) = :day", { day });
    }

    if (month !== undefined) {
      query.andWhere("EXTRACT(MONTH FROM payment.created_at) = :month", { month });
    }

    if (year !== undefined) {
      query.andWhere("EXTRACT(YEAR FROM payment.created_at) = :year", { year });
    }

    if (dateFrom) {
      query.andWhere("payment.created_at >= :dateFrom", { dateFrom });
    }

    if (dateTo) {
      const dateToExclusive = new Date(dateTo);
      dateToExclusive.setUTCDate(dateToExclusive.getUTCDate() + 1);
      query.andWhere("payment.created_at < :dateToExclusive", { dateToExclusive });
    }

    if (expirationFrom) {
      query.andWhere("payment.expiration_date >= :expirationFrom", { expirationFrom });
    }

    if (expirationTo) {
      const expirationToExclusive = new Date(expirationTo);
      expirationToExclusive.setUTCDate(expirationToExclusive.getUTCDate() + 1);
      query.andWhere("payment.expiration_date < :expirationToExclusive", { expirationToExclusive });
    }

    if (options.expired !== undefined) {
      const isExpiredFilter = options.expired === true || options.expired === "true";
      if (isExpiredFilter) {
        query.andWhere("payment.expiration_date IS NOT NULL AND payment.expiration_date < NOW()");
      } else {
        query.andWhere("(payment.expiration_date IS NULL OR payment.expiration_date >= NOW())");
      }
    }

    const [data, total] = await query
      .orderBy("payment.created_at", "DESC")
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

    return {
      data,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async verifyReceipt(
    userId: string,
    imagePath: string,
    options?: VerifyReceiptOptions
  ): Promise<VerifyPaymentResult> {
    // Flag to bypass external RECEIPT_VERIFY_API_BASE verification.
    // Set to false or configure RECEIPT_VERIFY_BYPASS=false to re-enable upstream API verification.
    const bypassVerification = process.env.RECEIPT_VERIFY_BYPASS !== "false";

    const isZelle = options?.provider?.toLowerCase() === "zelle";

    if (bypassVerification || isZelle) {
      // 1. Simulate submission process for approximately 7 seconds (skip delay only if needed, keep consistent UX)
      await new Promise((resolve) => setTimeout(resolve, 7000));

      // 2. Fetch user to determine role and expected payment amount
      const user = await userRepo().findOne({
        where: { id: userId },
        relations: ["membershipCategoryEntity"],
      });

      // Resolve category entity from database
      let categoryEntity: MembershipCategory | null = null;
      const catInput =
        options?.membershipCategoryId ||
        options?.membershipCategory ||
        user?.membership_category_id ||
        user?.membershipCategory;

      if (catInput && typeof catInput === "string" && catInput.trim()) {
        const catTrimmed = catInput.trim();
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(catTrimmed);
        if (isUuid) {
          categoryEntity = await AppDataSource.getRepository(MembershipCategory).findOne({ where: { id: catTrimmed } });
        }
        if (!categoryEntity) {
          categoryEntity = await AppDataSource.getRepository(MembershipCategory).findOne({ where: { code: catTrimmed.toLowerCase() } });
        }
        if (!categoryEntity) {
          const allCats = await AppDataSource.getRepository(MembershipCategory).find();
          const cleanInput = catTrimmed.toLowerCase().replace(/[^a-z0-9]/g, "");
          categoryEntity =
            allCats.find(
              (c) =>
                c.code.toLowerCase().replace(/[^a-z0-9]/g, "") === cleanInput ||
                c.name.toLowerCase().replace(/[^a-z0-9]/g, "") === cleanInput
            ) || null;
        }
      }

      const categoryKey = categoryEntity
        ? categoryEntity.code
        : (options?.membershipCategory || user?.membershipCategory || null);
      const categoryId = categoryEntity ? categoryEntity.id : null;
      const categoryAmount = categoryEntity
        ? Number(categoryEntity.amount)
        : (options?.expectedAmount ?? null);

      let expectedAmount = categoryAmount ? Number(categoryAmount) : 0;
      if (expectedAmount <= 0 && user) {
        if (user.membershipCategory) {
          const userCat = resolveMembershipCategory(user.membershipCategory);
          if (userCat) {
            expectedAmount = userCat.amount;
          }
        }
        if (expectedAmount <= 0) {
          const rolePayment = await rolePaymentRepo().findOne({ where: { role: user.role } });
          if (rolePayment) {
            expectedAmount = Number(rolePayment.monthlyAmount);
          }
        }
      }

      const targetCategoryAmount = isZelle
        ? 50
        : (categoryAmount
          ? Number(categoryAmount)
          : (expectedAmount > 0 ? expectedAmount : 0));
      const storedPaymentAmount = targetCategoryAmount > 0
        ? targetCategoryAmount.toFixed(2)
        : "0.00";
      const storedExpectedAmount = targetCategoryAmount > 0
        ? targetCategoryAmount.toFixed(2)
        : null;

      // 3. Store uploaded image & create payment record with Pending status
      const payment = await repo().save(repo().create({
        user_id: userId,
        membership_category_id: categoryId,
        membershipCategoryEntity: categoryEntity || null,
        image: imagePath,
        url: null,
        provider: isZelle ? "zelle" : null,
        reference: null,
        status: PaymentStatus.PENDING,
        date: new Date(),
        time: currentTime(),
        amount: storedPaymentAmount,
        membershipCategory: categoryKey,
        expectedAmount: storedExpectedAmount,
        expirationDate: null,
      }));

      return {
        verified: false,
        payment,
        message: "Payment receipt submitted successfully. It will be reviewed by our team shortly.",
        reason: "Receipt submitted for admin review",
      };
    }

    const base64Image = this.readImageAsBase64(imagePath);

    let payload: VerificationPayload | null = null;
    let statusCode = 500;
    let reason = "Receipt could not be verified";

    try {
      const response = await this.callVerificationApi(base64Image);
      console.log("this is the response from the site .................." , response) ;
      statusCode = response.statusCode;
      if (response.body) {
        payload = response.body;
      } else {
        reason = "Receipt verification service returned an invalid response";
      }
    } catch (error) {
      reason = error instanceof Error ? error.message : "Receipt verification request failed";
    }

    // Fetch user to determine role and expected payment amount
    const user = await userRepo().findOne({
      where: { id: userId },
      relations: ["membershipCategoryEntity"],
    });

    // Resolve category entity from database
    let categoryEntity: MembershipCategory | null = null;
    const catInput =
      options?.membershipCategoryId ||
      options?.membershipCategory ||
      user?.membership_category_id ||
      user?.membershipCategory;

    if (catInput && typeof catInput === "string" && catInput.trim()) {
      const catTrimmed = catInput.trim();
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(catTrimmed);
      if (isUuid) {
        categoryEntity = await AppDataSource.getRepository(MembershipCategory).findOne({ where: { id: catTrimmed } });
      }
      if (!categoryEntity) {
        categoryEntity = await AppDataSource.getRepository(MembershipCategory).findOne({ where: { code: catTrimmed.toLowerCase() } });
      }
      if (!categoryEntity) {
        const allCats = await AppDataSource.getRepository(MembershipCategory).find();
        const cleanInput = catTrimmed.toLowerCase().replace(/[^a-z0-9]/g, "");
        categoryEntity =
          allCats.find(
            (c) =>
              c.code.toLowerCase().replace(/[^a-z0-9]/g, "") === cleanInput ||
              c.name.toLowerCase().replace(/[^a-z0-9]/g, "") === cleanInput
          ) || null;
      }
    }

    const categoryKey = categoryEntity
      ? categoryEntity.code
      : (options?.membershipCategory || user?.membershipCategory || null);
    const categoryId = categoryEntity ? categoryEntity.id : null;
    const categoryAmount = categoryEntity
      ? Number(categoryEntity.amount)
      : (options?.expectedAmount ?? null);
    const categoryLabel = categoryEntity
      ? categoryEntity.name
      : (getMembershipCategoryLabel(categoryKey) || undefined);

    let expectedAmount = categoryAmount ? Number(categoryAmount) : 0;
    if (expectedAmount <= 0 && user) {
      if (user.membershipCategory) {
        const userCat = resolveMembershipCategory(user.membershipCategory);
        if (userCat) {
          expectedAmount = userCat.amount;
        }
      }
      if (expectedAmount <= 0) {
        const rolePayment = await rolePaymentRepo().findOne({ where: { role: user.role } });
        if (rolePayment) {
          expectedAmount = Number(rolePayment.monthlyAmount);
        }
      }
    }

    const upstream = payload ? asRecord(payload.upstream) : null;
    const upstreamResult = asRecord(upstream?.result);
    const verified = Boolean(
      statusCode < 400 &&
      upstream?.attempted === true &&
      upstreamResult?.ok === true
    );

    // Call dedicated bank response verification service
    // For now, do not verify payment amount based on membership category (verifyCategoryAmount: false)
    let bankResult: BankVerificationResult | null = null;
    if (payload && (verified || payload.source === "awash-html" || upstream?.attempted === true)) {
      bankResult = bankResponseService.verifyBankResponse({
        payload,
        userRole: user?.role,
        expectedAmount,
        membershipCategoryLabel: categoryLabel,
        verifyCategoryAmount: false,
      });
    }

    // Determine category price to record as payment amount
    const targetCategoryAmount = categoryAmount
      ? Number(categoryAmount)
      : (expectedAmount > 0 ? expectedAmount : 0);
    const storedPaymentAmount = targetCategoryAmount > 0
      ? targetCategoryAmount.toFixed(2)
      : (bankResult ? bankResult.formattedAmount : "0.00");
    const storedExpectedAmount = targetCategoryAmount > 0
      ? targetCategoryAmount.toFixed(2)
      : null;

    if (bankResult) {
      // Check duplicate URL
      if (bankResult.url) {
        const duplicateByUrl = await repo().findOne({ where: { url: bankResult.url } });
        if (duplicateByUrl) {
          deleteFile(imagePath);
          return {
            verified: true,
            duplicate: true,
            message: "Duplicate image: payment receipt URL already exists",
            existing_payment_id: duplicateByUrl.id,
          };
        }
      }

      // Check duplicate Reference
      if (bankResult.reference) {
        const duplicateByReference = await repo().findOne({ where: { reference: bankResult.reference } });
        if (duplicateByReference) {
          deleteFile(imagePath);
          return {
            verified: true,
            duplicate: true,
            message: "Duplicate image: payment reference already exists",
            existing_payment_id: duplicateByReference.id,
          };
        }
      }

      const payment = await repo().save(repo().create({
        user_id: userId,
        membership_category_id: categoryId,
        membershipCategoryEntity: categoryEntity || null,
        image: imagePath,
        url: bankResult.url,
        provider: bankResult.provider,
        reference: bankResult.reference,
        status: bankResult.status,
        date: bankResult.transactionTime,
        time: bankResult.time,
        amount: storedPaymentAmount,
        membershipCategory: categoryKey,
        expectedAmount: storedExpectedAmount,
        expirationDate: bankResult.expirationDate,
      }));

      if (bankResult.status === PaymentStatus.ACCEPTED) {
        await this.activateUserOnSuccessfulPayment(userId, categoryKey, categoryId);
        return {
          verified: true,
          duplicate: false,
          payment,
          message: bankResult.message,
        };
      }

      // PENDING (e.g. underpaid amount) or REJECTED (e.g. receiver name or account mismatch)
      return {
        verified: false,
        payment,
        message: bankResult.message,
        reason: bankResult.reason || bankResult.message,
      };
    }

    if (!verified && payload) {
      const upstreamReason = asString(upstream?.reason);
      if (upstreamReason) {
        reason = upstreamReason;
      }
    }

    const payment = await repo().save(repo().create({
      user_id: userId,
      membership_category_id: categoryId,
      membershipCategoryEntity: categoryEntity || null,
      image: imagePath,
      url: null,
      provider: null,
      reference: null,
      status: PaymentStatus.PENDING,
      date: new Date(),
      time: currentTime(),
      amount: storedPaymentAmount,
      membershipCategory: categoryKey,
      expectedAmount: storedExpectedAmount,
      expirationDate: null,
    }));

    return {
      verified: false,
      payment,
      message: "Payment verification was unsuccessful",
      reason,
    };
  }

  private readImageAsBase64(imagePath: string): string {
    const cleanPath = imagePath.replace(/^\/+/, "");
    const fullPath = path.resolve(process.cwd(), cleanPath);
    const fileBuffer = fs.readFileSync(fullPath);
    return fileBuffer.toString("base64");
  }

  private parsePositiveInteger(value: number | undefined, fallback: number): number {
    if (value === undefined) return fallback;
    if (!Number.isInteger(value) || value < 1) {
      throw new AppError(400, "page and limit must be positive integers");
    }
    return value;
  }

  private parseDateFilter(value: string | undefined, fieldName: string): Date | undefined {
    if (!value) return undefined;

    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      throw new AppError(400, `${fieldName} must be a valid date`);
    }
    return parsed;
  }

  private parseDay(value: number | undefined): number | undefined {
    if (value === undefined) return undefined;
    if (!Number.isInteger(value) || value < 1 || value > 31) {
      throw new AppError(400, "day must be an integer between 1 and 31");
    }
    return value;
  }

  private parseExactDateOrDay(
    dateValue: string | undefined,
    existingDay: number | undefined
  ): { exactDate?: string; day?: number } {
    if (!dateValue || !dateValue.trim()) {
      return { day: existingDay };
    }

    const trimmed = dateValue.trim();

    if (/^\d{1,2}$/.test(trimmed)) {
      const dayNum = Number(trimmed);
      if (dayNum >= 1 && dayNum <= 31) {
        if (existingDay !== undefined && existingDay !== dayNum) {
          throw new AppError(400, "Conflicting day values provided in date and day parameters");
        }
        return { day: dayNum };
      }
      throw new AppError(400, "date as day of month must be between 1 and 31");
    }

    const formatted = parseDateString(trimmed);
    if (!formatted) {
      throw new AppError(400, "date must be a valid date (e.g. YYYY-MM-DD) or day number (1-31)");
    }

    return { exactDate: formatted, day: existingDay };
  }

  private parseMonth(value: number | string | undefined): number | undefined {
    if (value === undefined || value === null || value === "") return undefined;

    if (typeof value === "number") {
      if (!Number.isInteger(value) || value < 1 || value > 12) {
        throw new AppError(400, "month must be an integer between 1 and 12");
      }
      return value;
    }

    const str = String(value).trim().toLowerCase();
    const num = Number(str);
    if (!Number.isNaN(num) && Number.isInteger(num)) {
      if (num < 1 || num > 12) {
        throw new AppError(400, "month must be an integer between 1 and 12");
      }
      return num;
    }

    if (MONTH_NAMES[str] !== undefined) {
      return MONTH_NAMES[str];
    }

    throw new AppError(400, "month must be an integer between 1 and 12 or a valid month name");
  }

  private parseYear(value: number | undefined): number | undefined {
    if (value === undefined) return undefined;
    if (!Number.isInteger(value) || value < 1 || value > 9999) {
      throw new AppError(400, "year must be a valid integer");
    }
    return value;
  }

  private normalizeStatusValue(raw: string): PaymentStatus | null {
    const clean = raw.trim().toLowerCase();
    if (clean === "accepted" || clean === "accpeted" || clean === "accept") {
      return PaymentStatus.ACCEPTED;
    }
    if (clean === "rejected" || clean === "reject" || clean === "rejection") {
      return PaymentStatus.REJECTED;
    }
    if (clean === "pending" || clean === "pend") {
      return PaymentStatus.PENDING;
    }
    return null;
  }

  private parseStatus(
    value: PaymentStatus | PaymentStatus[] | string | string[] | undefined
  ): PaymentStatus[] | undefined {
    if (value === undefined || value === null || value === "") return undefined;

    let rawList: string[] = [];
    if (Array.isArray(value)) {
      rawList = value.map(String);
    } else if (typeof value === "string") {
      rawList = value.split(",").map((s) => s.trim()).filter(Boolean);
    } else {
      rawList = [String(value)];
    }

    if (rawList.length === 0) return undefined;

    const parsedStatuses: PaymentStatus[] = [];
    for (const raw of rawList) {
      const clean = raw.trim().toLowerCase();
      if (clean === "all") continue;
      const normalized = this.normalizeStatusValue(raw);
      if (!normalized) {
        throw new AppError(
          400,
          `status must be accepted, rejected, or pending (received "${raw}")`
        );
      }
      if (!parsedStatuses.includes(normalized)) {
        parsedStatuses.push(normalized);
      }
    }

    return parsedStatuses.length > 0 ? parsedStatuses : undefined;
  }

  private extractVerifiedData(payload: VerificationPayload): VerificationData | null {
    const detected = asRecord(payload.detected);
    const receipt = asRecord(payload.receipt);
    const upstream = asRecord(payload.upstream);
    const upstreamResult = asRecord(upstream?.result);
    const upstreamReceipt = asRecord(upstreamResult?.receipt);

    const url = asString(upstream?.url)
      ?? asString(payload.url)
      ?? asString(detected?.url)
      ?? asString(receipt?.url)
      ?? asString(upstreamReceipt?.url);
    const provider = asString(upstreamResult?.providerKey)
      ?? asString(detected?.provider)
      ?? asString(receipt?.provider)
      ?? asString(upstreamReceipt?.provider);
    const reference = upstreamReceipt
      ? findReference(upstreamReceipt, detected)
      : asString(detected?.reference);
    const parsedDate = parseReceiptDate(
      upstreamReceipt ? findPaymentDate(upstreamReceipt) : null
    );
    const amountValue = upstreamReceipt ? findAmount(upstreamReceipt) : null;

    if (!url || !provider || !reference) {
      return null;
    }

    const receiptRecord = (upstreamReceipt ?? receipt) as Record<string, unknown> | null;
    const explicitExpiration = findExpirationDate(receiptRecord, detected);
    const expirationDate = explicitExpiration ?? this.calculateDefaultExpirationDate(parsedDate);

    return {
      url,
      provider,
      reference,
      date: parsedDate,
      time: parsedDate.toISOString().slice(11, 19),
      amount: normalizeAmount(amountValue),
      expirationDate,
    };
  }

  private callVerificationApi(base64Image: string): Promise<VerificationResponse> {
    const apiBase = (process.env.RECEIPT_VERIFY_API_BASE || "https://links.et").replace(/\/+$/, "");
    const endpoint = process.env.RECEIPT_VERIFY_ENDPOINT || "/api/verify-image";
    const apiKey = process.env.RECEIPT_VERIFY_API_KEY;
    const timeoutMs = Number(process.env.RECEIPT_VERIFY_TIMEOUT_MS || 60000);

    if (!apiKey) {
      throw new Error("Receipt verification API key is not configured");
    }

    const targetUrl = new URL(`${apiBase}${endpoint.startsWith("/") ? endpoint : `/${endpoint}`}`);
    const requestBody = JSON.stringify({ images: [{ imageBase64: base64Image }] });

    return new Promise((resolve, reject) => {
      const req = https.request(
        targetUrl,
        {
          method: "POST",
          headers: {
            "x-api-key": apiKey,
            "content-type": "application/json",
            accept: "application/json",
            "content-length": Buffer.byteLength(requestBody).toString(),
          },
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
          res.on("end", () => {
            const raw = Buffer.concat(chunks).toString("utf8");
            let parsed: VerificationPayload | null = null;
            try {
              parsed = raw ? JSON.parse(raw) as VerificationPayload : null;
            } catch {
              parsed = null;
            }

            const statusCode = res.statusCode ?? 500;
            if (statusCode >= 400 && !parsed) {
              return reject(new Error(`Verification API responded with status ${statusCode}`));
            }

            resolve({ statusCode, body: parsed });
          });
        }
      );

      req.on("error", (error) => reject(error));
      req.setTimeout(timeoutMs, () => {
        req.destroy(new Error("Receipt verification request timed out"));
      });
      req.write(requestBody);
      req.end();
    });
  }

  private async activateUserOnSuccessfulPayment(
    userId: string,
    membershipCategory?: string | null,
    membershipCategoryId?: string | null
  ): Promise<void> {
    const user = await userRepo().findOne({ where: { id: userId } });
    if (!user) return;

    if (membershipCategoryId) {
      user.membership_category_id = membershipCategoryId;
    }
    if (membershipCategory) {
      user.membershipCategory = membershipCategory;
      user.membership_category = membershipCategory;
    }
    if (!user.membership_category_id && membershipCategory) {
      const cat = await AppDataSource.getRepository(MembershipCategory).findOne({ where: { code: membershipCategory } });
      if (cat) {
        user.membership_category_id = cat.id;
      }
    }

    if (user.status !== UserStatus.SUSPENDED) {
      user.status = UserStatus.ACTIVE;
      user.is_active = true;
    }
    user.updated_at = new Date();
    await userRepo().save(user);
  }

  async selectMembershipCategory(
    userId: string,
    categoryInput: string
  ): Promise<{
    user: User;
    membershipCategory: any;
  }> {
    if (!categoryInput || typeof categoryInput !== "string" || !categoryInput.trim()) {
      throw new AppError(400, "Membership category is required");
    }

    const catTrimmed = categoryInput.trim();
    let categoryEntity: MembershipCategory | null = null;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(catTrimmed);

    if (isUuid) {
      categoryEntity = await AppDataSource.getRepository(MembershipCategory).findOne({ where: { id: catTrimmed } });
    }
    if (!categoryEntity) {
      categoryEntity = await AppDataSource.getRepository(MembershipCategory).findOne({
        where: { code: catTrimmed.toLowerCase() },
      });
    }
    if (!categoryEntity) {
      const allCats = await AppDataSource.getRepository(MembershipCategory).find();
      const cleanInput = catTrimmed.toLowerCase().replace(/[^a-z0-9]/g, "");
      categoryEntity =
        allCats.find(
          (c) =>
            c.code.toLowerCase().replace(/[^a-z0-9]/g, "") === cleanInput ||
            c.name.toLowerCase().replace(/[^a-z0-9]/g, "") === cleanInput
        ) || null;
    }

    const resolved = resolveMembershipCategory(catTrimmed);
    const categoryCode = categoryEntity ? categoryEntity.code : (resolved ? resolved.id : catTrimmed);
    const categoryId = categoryEntity ? categoryEntity.id : null;

    const user = await userRepo().findOne({
      where: { id: userId },
      relations: ["membershipCategoryEntity"],
    });

    if (!user) {
      throw new AppError(404, "User not found");
    }

    user.membership_category_id = categoryId;
    user.membershipCategory = categoryCode;
    user.membership_category = categoryCode;
    user.membershipCategoryEntity = categoryEntity || null;
    user.updated_at = new Date();

    const savedUser = await userRepo().save(user);
    savedUser.membershipCategoryEntity = categoryEntity || null;

    return {
      user: savedUser,
      membershipCategory: categoryEntity
        ? {
            id: categoryEntity.code,
            code: categoryEntity.code,
            categoryId: categoryEntity.id,
            name: categoryEntity.name,
            amount: Number(categoryEntity.amount),
            currency: categoryEntity.currency,
            formattedPrice:
              categoryEntity.formattedPrice ||
              `${categoryEntity.currency} ${Number(categoryEntity.amount).toLocaleString()}`,
            tier: categoryEntity.tier,
            description: categoryEntity.description || "",
            popular: categoryEntity.popular,
          }
        : resolved
        ? {
            id: resolved.id,
            code: resolved.id,
            categoryId: null,
            name: resolved.name,
            amount: resolved.amount,
            currency: resolved.currency,
            formattedPrice: resolved.formattedPrice,
            tier: resolved.tier,
            description: resolved.description,
            popular: resolved.popular,
          }
        : null,
    };
  }
}

export const paymentService = new PaymentService();
