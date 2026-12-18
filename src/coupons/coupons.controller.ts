import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CouponsService } from './coupons.service';
import { JwtGuard } from '../auth/jwt.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { CurrentUser } from '../auth/current-user.decorator';
import type {
  CreateCouponDto,
  UpdateCouponDto,
  ValidateCouponDto,
} from './coupons.dto';

@UseGuards(JwtGuard, RolesGuard)
@Roles('ADMIN')
@Controller('admin/coupons')
export class AdminCouponsController {
  constructor(private coupons: CouponsService) {}

  @Get()
  list() {
    return this.coupons.list();
  }

  @Post()
  create(@Body() body: CreateCouponDto) {
    return this.coupons.create(body);
  }

  @Post('generate-code')
  async generateCode() {
    return { code: await this.coupons.generateCode() };
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() body: UpdateCouponDto) {
    return this.coupons.update(id, body);
  }
}

@UseGuards(JwtGuard)
@Controller('me/coupons')
export class CustomerCouponsController {
  constructor(private coupons: CouponsService) {}

  // Preview a coupon against the current pre-tax subtotal (paise).
  @Post('validate')
  async validate(
    @CurrentUser() user: { id: string },
    @Body() body: ValidateCouponDto,
  ) {
    const r = await this.coupons.validateAndCompute(
      body.code,
      user.id,
      body.subtotal,
    );
    return { code: r.code, discount: r.discount };
  }
}
