import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { CouponsService } from './coupons.service';
import {
  AdminCouponsController,
  CustomerCouponsController,
} from './coupons.controller';
import { JwtGuard } from '../auth/jwt.guard';
import { RolesGuard } from '../auth/roles.guard';

@Module({
  imports: [
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.get<string>('JWT_SECRET'),
      }),
    }),
  ],
  controllers: [AdminCouponsController, CustomerCouponsController],
  providers: [CouponsService, JwtGuard, RolesGuard],
  exports: [CouponsService],
})
export class CouponsModule {}
