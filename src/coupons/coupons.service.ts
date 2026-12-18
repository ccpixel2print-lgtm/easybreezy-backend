import {
  Injectable,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomInt } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import type {
  CreateCouponDto,
  UpdateCouponDto,
  CouponValidation,
} from './coupons.dto';

type Tx = Prisma.TransactionClient;

const CODE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const CODE_LENGTH = 8;
const MAX_INT = 2_147_483_647; // Prisma Int (32-bit)

@Injectable()
export class CouponsService {
  constructor(private prisma: PrismaService) {}

  // ---------- customer-facing validation ----------

  /**
   * Validate a coupon for a user + pre-tax subtotal and compute the discount.
   * `subtotal` and the returned `discount` are in paise. Pure read — does NOT
   * record a redemption (see `redeem`, called inside the order transaction).
   */
  async validateAndCompute(
    code: string,
    userId: string,
    subtotal: number,
  ): Promise<CouponValidation> {
    const clean = (code ?? '').trim();
    if (!clean) throw new BadRequestException('Please enter a coupon code.');
    if (!Number.isInteger(subtotal) || subtotal <= 0) {
      throw new BadRequestException('Invalid order subtotal.');
    }

    const coupon = await this.prisma.coupon.findFirst({
      where: { code: { equals: clean, mode: 'insensitive' } },
    });
    if (!coupon || !coupon.active) {
      throw new BadRequestException('Invalid or expired coupon code.');
    }

    const now = new Date();
    if (coupon.startsAt && coupon.startsAt > now) {
      throw new BadRequestException('This coupon is not active yet.');
    }
    if (coupon.endsAt && coupon.endsAt < now) {
      throw new BadRequestException('This coupon has expired.');
    }
    if (subtotal < coupon.minOrderValue) {
      throw new BadRequestException(
        `This coupon needs a minimum order of ₹${(coupon.minOrderValue / 100).toFixed(2)}.`,
      );
    }
    if (
      coupon.maxTotalUses !== null &&
      coupon.totalUses >= coupon.maxTotalUses
    ) {
      throw new BadRequestException('This coupon has reached its usage limit.');
    }
    if (coupon.maxUsesPerCustomer !== null) {
      const used = await this.prisma.couponRedemption.count({
        where: { couponId: coupon.id, userId },
      });
      if (used >= coupon.maxUsesPerCustomer) {
        throw new BadRequestException(
          'You have already used this coupon the maximum number of times.',
        );
      }
    }

    // FLAT: capped at subtotal. PERCENT: floor, also capped at subtotal.
    const raw =
      coupon.discountType === 'PERCENT'
        ? Math.floor((subtotal * coupon.discountValue) / 100)
        : coupon.discountValue;
    const discount = Math.min(raw, subtotal);
    if (discount <= 0) {
      throw new BadRequestException(
        'This coupon gives no discount on this order.',
      );
    }

    return { couponId: coupon.id, code: coupon.code, discount };
  }

  /**
   * Record a redemption and bump totalUses. Call inside the order-creating
   * transaction. Re-checks the usage limits atomically so concurrent
   * checkouts cannot exceed them.
   */
  async redeem(
    tx: Tx,
    params: {
      couponId: string;
      userId: string;
      orderId: string;
      amount: number;
    },
  ): Promise<void> {
    const { couponId, userId, orderId, amount } = params;
    const coupon = await tx.coupon.findUnique({ where: { id: couponId } });
    if (!coupon || !coupon.active) {
      throw new BadRequestException('Invalid or expired coupon code.');
    }
    if (coupon.maxUsesPerCustomer !== null) {
      const used = await tx.couponRedemption.count({
        where: { couponId, userId },
      });
      if (used >= coupon.maxUsesPerCustomer) {
        throw new BadRequestException(
          'You have already used this coupon the maximum number of times.',
        );
      }
    }
    // Atomic guarded increment: only succeeds while under the total limit.
    const bumped = await tx.coupon.updateMany({
      where:
        coupon.maxTotalUses === null
          ? { id: couponId }
          : { id: couponId, totalUses: { lt: coupon.maxTotalUses } },
      data: { totalUses: { increment: 1 } },
    });
    if (bumped.count === 0) {
      throw new BadRequestException('This coupon has reached its usage limit.');
    }
    await tx.couponRedemption.create({
      data: { couponId, userId, orderId, amount },
    });
  }

  // ---------- admin CRUD ----------

  async list() {
    return this.prisma.coupon.findMany({ orderBy: { createdAt: 'desc' } });
  }

  async create(dto: CreateCouponDto) {
    const code = this.cleanCode(dto.code);
    const data = this.buildData(dto);
    const exists = await this.prisma.coupon.findFirst({
      where: { code: { equals: code, mode: 'insensitive' } },
      select: { id: true },
    });
    if (exists)
      throw new BadRequestException('A coupon with this code already exists.');
    return this.prisma.coupon.create({
      data: { ...data, code },
    });
  }

  async update(id: string, dto: UpdateCouponDto) {
    const existing = await this.prisma.coupon.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Coupon not found.');

    // Validate the merged result so partial updates cannot create an invalid coupon.
    const merged: CreateCouponDto = {
      code: existing.code,
      discountType: (dto.discountType ??
        existing.discountType) as CreateCouponDto['discountType'],
      discountValue: dto.discountValue ?? existing.discountValue,
      minOrderValue: dto.minOrderValue ?? existing.minOrderValue,
      maxTotalUses:
        dto.maxTotalUses !== undefined
          ? dto.maxTotalUses
          : existing.maxTotalUses,
      maxUsesPerCustomer:
        dto.maxUsesPerCustomer !== undefined
          ? dto.maxUsesPerCustomer
          : existing.maxUsesPerCustomer,
      active: dto.active ?? existing.active,
      startsAt:
        dto.startsAt !== undefined
          ? dto.startsAt
          : (existing.startsAt?.toISOString() ?? null),
      endsAt:
        dto.endsAt !== undefined
          ? dto.endsAt
          : (existing.endsAt?.toISOString() ?? null),
    };
    const full = this.buildData(merged);

    // Only write what the caller actually sent.
    const data: Prisma.CouponUpdateInput = {};
    if (dto.discountType !== undefined) data.discountType = full.discountType;
    if (dto.discountValue !== undefined)
      data.discountValue = full.discountValue;
    if (dto.minOrderValue !== undefined)
      data.minOrderValue = full.minOrderValue;
    if (dto.maxTotalUses !== undefined) data.maxTotalUses = full.maxTotalUses;
    if (dto.maxUsesPerCustomer !== undefined)
      data.maxUsesPerCustomer = full.maxUsesPerCustomer;
    if (dto.active !== undefined) data.active = full.active;
    if (dto.startsAt !== undefined) data.startsAt = full.startsAt;
    if (dto.endsAt !== undefined) data.endsAt = full.endsAt;
    if (Object.keys(data).length === 0) {
      throw new BadRequestException('No changes provided.');
    }
    return this.prisma.coupon.update({ where: { id }, data });
  }

  /** Random 8-char uppercase alphanumeric code, unique among existing coupons. */
  async generateCode(): Promise<string> {
    for (let attempt = 0; attempt < 10; attempt++) {
      let code = '';
      for (let i = 0; i < CODE_LENGTH; i++) {
        code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
      }
      const taken = await this.prisma.coupon.findFirst({
        where: { code: { equals: code, mode: 'insensitive' } },
        select: { id: true },
      });
      if (!taken) return code;
    }
    throw new BadRequestException(
      'Could not generate a unique code. Try again.',
    );
  }

  // ---------- helpers ----------

  private cleanCode(raw: string): string {
    const code = (raw ?? '').trim().toUpperCase();
    if (!/^[A-Z0-9_-]{3,32}$/.test(code)) {
      throw new BadRequestException(
        'Code must be 3-32 characters: letters, numbers, - or _.',
      );
    }
    return code;
  }

  private intOrThrow(v: unknown, label: string, min: number): number {
    if (
      typeof v !== 'number' ||
      !Number.isInteger(v) ||
      v < min ||
      v > MAX_INT
    ) {
      throw new BadRequestException(
        `${label} must be a whole number${min > 0 ? ` of at least ${min}` : ''}.`,
      );
    }
    return v;
  }

  private dateOrNull(v: string | null | undefined, label: string): Date | null {
    if (v === null || v === undefined || v === '') return null;
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) {
      throw new BadRequestException(`${label} is not a valid date.`);
    }
    return d;
  }

  /** Validate + normalise coupon fields into Prisma-ready values. */
  private buildData(dto: CreateCouponDto) {
    if (dto.discountType !== 'FLAT' && dto.discountType !== 'PERCENT') {
      throw new BadRequestException(
        "discountType must be 'FLAT' or 'PERCENT'.",
      );
    }
    const discountValue = this.intOrThrow(
      dto.discountValue,
      'Discount value',
      1,
    );
    if (dto.discountType === 'PERCENT' && discountValue > 100) {
      throw new BadRequestException('A percent discount cannot exceed 100.');
    }
    const minOrderValue =
      dto.minOrderValue === undefined || dto.minOrderValue === null
        ? 0
        : this.intOrThrow(dto.minOrderValue, 'Minimum order value', 0);
    const maxTotalUses =
      dto.maxTotalUses === undefined || dto.maxTotalUses === null
        ? null
        : this.intOrThrow(dto.maxTotalUses, 'Max total uses', 1);
    const maxUsesPerCustomer =
      dto.maxUsesPerCustomer === undefined || dto.maxUsesPerCustomer === null
        ? null
        : this.intOrThrow(dto.maxUsesPerCustomer, 'Max uses per customer', 1);
    const startsAt = this.dateOrNull(dto.startsAt, 'Start date');
    const endsAt = this.dateOrNull(dto.endsAt, 'End date');
    if (startsAt && endsAt && endsAt <= startsAt) {
      throw new BadRequestException('End date must be after the start date.');
    }
    return {
      discountType: dto.discountType,
      discountValue,
      minOrderValue,
      maxTotalUses,
      maxUsesPerCustomer,
      active: dto.active ?? true,
      startsAt,
      endsAt,
    };
  }
}
