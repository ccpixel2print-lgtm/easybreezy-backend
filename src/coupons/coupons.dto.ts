export type CouponDiscountType = 'FLAT' | 'PERCENT';

export interface CreateCouponDto {
  code: string;
  discountType: CouponDiscountType;
  discountValue: number; // paise if FLAT; whole-number percent if PERCENT
  minOrderValue?: number; // paise; 0 = no minimum
  maxTotalUses?: number | null; // null = unlimited
  maxUsesPerCustomer?: number | null; // null = unlimited
  active?: boolean;
  startsAt?: string | null; // ISO date-time
  endsAt?: string | null; // ISO date-time
}

// The code itself is immutable once created (orders and redemptions refer to it).
export type UpdateCouponDto = Partial<Omit<CreateCouponDto, 'code'>>;

export interface ValidateCouponDto {
  code: string;
  subtotal: number; // pre-tax subtotal in paise
}

export interface CouponValidation {
  couponId: string;
  code: string;
  discount: number; // paise
}
