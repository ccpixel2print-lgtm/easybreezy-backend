import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';
import { Prisma, EmployeeProfile } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateStaffDto,
  UpdateStaffDto,
  EmployeeProfileInput,
} from './staff.dto';
import { CryptoService } from '../crypto/crypto.service';
import * as bcrypt from 'bcrypt';

const STAFF_ROLES = ['EMPLOYEE', 'SUPERVISOR'] as const;

const ALLOWED_SKILLS: readonly string[] = [
  'plumber',
  'electrician',
  'maid',
  'deep-cleaning',
  'ac-service',
  'bathroom-cleaning',
  'sofa-cleaning',
  'kitchen-cleaning',
];

@Injectable()
export class StaffService {
  constructor(
    private prisma: PrismaService,
    private crypto: CryptoService,
  ) {}

  private isStaffRole(role: string): role is (typeof STAFF_ROLES)[number] {
    return (STAFF_ROLES as readonly string[]).includes(role);
  }

  // ---- Create a staff member (EMPLOYEE or SUPERVISOR) ----
  // actorRole = role of the logged-in user making the request.
  async createStaff(actorRole: string, dto: CreateStaffDto) {
    const fullName = (dto.fullName ?? '').trim();
    const email = (dto.email ?? '').trim().toLowerCase();
    const phone = dto.phone?.trim() || null;
    const role = dto.role;
    const password = dto.password ?? '';

    if (!fullName) throw new BadRequestException('Full name is required.');
    if (!email || !email.includes('@')) {
      throw new BadRequestException('A valid email is required.');
    }
    if (!STAFF_ROLES.includes(role)) {
      throw new BadRequestException('Role must be EMPLOYEE or SUPERVISOR.');
    }
    if (password.length < 8) {
      throw new BadRequestException('Password must be at least 8 characters.');
    }

    // Permission rules:
    //  - ADMIN can create both EMPLOYEE and SUPERVISOR
    //  - SUPERVISOR can create only EMPLOYEE
    if (role === 'SUPERVISOR' && actorRole !== 'ADMIN') {
      throw new ForbiddenException('Only an admin can create supervisors.');
    }

    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException('A user with this email already exists.');
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const user = await this.prisma.user.create({
      data: {
        fullName,
        email,
        phone,
        role,
        passwordHash,
        status: 'active',
      },
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        role: true,
        status: true,
        createdAt: true,
      },
    });

    return user;
  }

  // ---- List staff, optionally filtered by role ----
  async listStaff(role?: string) {
    const where: Prisma.UserWhereInput = {
      role: { in: ['EMPLOYEE', 'SUPERVISOR'] },
    };
    if (role && this.isStaffRole(role)) {
      where.role = role;
    }
    return this.prisma.user.findMany({
      where,
      orderBy: [{ role: 'asc' }, { createdAt: 'desc' }],
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        role: true,
        status: true,
        createdAt: true,
        payoutRatePercent: true,
        employeeProfile: { select: { skills: true } },
      },
    });
  }

  // ---- Get one staff member (profile included, sensitive fields MASKED) ----
  async getStaff(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        role: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        payoutRatePercent: true,
        employeeProfile: true,
      },
    });
    if (!user || !this.isStaffRole(user.role)) {
      throw new NotFoundException('Staff member not found.');
    }

    return {
      ...user,
      employeeProfile: user.employeeProfile
        ? this.toMaskedProfile(user.employeeProfile)
        : null,
    };
  }

  // Shape a stored profile row for the ADMIN UI with sensitive fields masked.
  // Never returns *Enc ciphertext, never the full Aadhaar/PAN/account number.
  private toMaskedProfile(p: EmployeeProfile) {
    const { aadhaarEnc, panEnc, bankAccountEnc, ...rest } = p;
    return {
      ...rest,
      aadhaarMasked: p.aadhaarLast4 ? `XXXX XXXX ${p.aadhaarLast4}` : null,
      panMasked: p.panLast4 ? `XXXXXX${p.panLast4}` : null,
      bankAccountMasked: p.bankAccountLast4
        ? `••••${p.bankAccountLast4}`
        : null,
      hasAadhaar: aadhaarEnc !== null,
      hasPan: panEnc !== null,
      hasBankAccount: bankAccountEnc !== null,
    };
  }

  // Normalise + validate Aadhaar (12 digits) and PAN (ABCDE1234F).
  private cleanAadhaar(v: string): string {
    const digits = v.replace(/\s+/g, '');
    if (!/^\d{12}$/.test(digits)) {
      throw new BadRequestException('Aadhaar must be 12 digits.');
    }
    return digits;
  }
  private cleanPan(v: string): string {
    const pan = v.trim().toUpperCase();
    if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) {
      throw new BadRequestException('PAN must look like ABCDE1234F.');
    }
    return pan;
  }

  // Build the Prisma data object for an EmployeeProfile from the input DTO.
  // Encrypts sensitive fields and derives *Last4. Only sets keys that were
  // provided (so a partial update doesn't wipe untouched fields).
  private buildProfileData(
    input: EmployeeProfileInput,
  ): Prisma.EmployeeProfileUncheckedUpdateInput {
    const data: Prisma.EmployeeProfileUncheckedUpdateInput = {};

    const setIf = (
      key: keyof Prisma.EmployeeProfileUncheckedUpdateInput,
      val: string | undefined,
    ) => {
      if (val !== undefined) {
        (data[key] as string | null) = val === '' ? null : val;
      }
    };

    // Personal
    if (input.dateOfBirth !== undefined)
      data.dateOfBirth = input.dateOfBirth ? new Date(input.dateOfBirth) : null;
    setIf('alternatePhone', input.alternatePhone?.trim());
    setIf('gender', input.gender?.trim());

    // Skills (service slugs)
    if (input.skills !== undefined) {
      const skills = Array.isArray(input.skills) ? input.skills : [];
      for (const skill of skills) {
        if (!ALLOWED_SKILLS.includes(skill)) {
          throw new BadRequestException(`Unknown skill: ${String(skill)}`);
        }
      }
      data.skills = skills;
    }

    // Communication address
    setIf('commAddressLine1', input.commAddressLine1?.trim());
    setIf('commAddressLine2', input.commAddressLine2?.trim());
    setIf('commCity', input.commCity?.trim());
    setIf('commState', input.commState?.trim());
    setIf('commPincode', input.commPincode?.trim());

    // Permanent address
    setIf('permAddressLine1', input.permAddressLine1?.trim());
    setIf('permAddressLine2', input.permAddressLine2?.trim());
    setIf('permCity', input.permCity?.trim());
    setIf('permState', input.permState?.trim());
    setIf('permPincode', input.permPincode?.trim());
    if (input.permSameAsComm !== undefined)
      data.permSameAsComm = !!input.permSameAsComm;

    // Bank (account number encrypted; rest plaintext)
    setIf('bankIfsc', input.bankIfsc?.trim().toUpperCase());
    setIf('bankName', input.bankName?.trim());
    setIf('bankBranch', input.bankBranch?.trim());
    setIf('accountHolderName', input.accountHolderName?.trim());
    setIf('upiId', input.upiId?.trim());

    // Work profile
    if (input.yearsOfExperience !== undefined)
      data.yearsOfExperience =
        input.yearsOfExperience === null
          ? null
          : Number(input.yearsOfExperience);
    setIf('bio', input.bio?.trim());
    if (input.joinedOn !== undefined)
      data.joinedOn = input.joinedOn ? new Date(input.joinedOn) : null;

    // Emergency contact
    setIf('emergencyContactName', input.emergencyContactName?.trim());
    setIf('emergencyContactPhone', input.emergencyContactPhone?.trim());

    // KYC status
    if (input.kycStatus !== undefined) {
      if (!['pending', 'verified', 'rejected'].includes(input.kycStatus)) {
        throw new BadRequestException('Invalid kycStatus.');
      }
      data.kycStatus = input.kycStatus;
    }

    // --- Sensitive fields: encrypt + last4 ---
    // Empty string means "clear this field"; undefined means "leave unchanged".
    if (input.aadhaar !== undefined) {
      if (!input.aadhaar) {
        data.aadhaarEnc = null;
        data.aadhaarLast4 = null;
      } else {
        const a = this.cleanAadhaar(input.aadhaar);
        data.aadhaarEnc = this.crypto.encrypt(a);
        data.aadhaarLast4 = a.slice(-4);
      }
    }
    if (input.pan !== undefined) {
      if (!input.pan) {
        data.panEnc = null;
        data.panLast4 = null;
      } else {
        const pan = this.cleanPan(input.pan);
        data.panEnc = this.crypto.encrypt(pan);
        data.panLast4 = pan.slice(-4);
      }
    }
    if (input.bankAccountNumber !== undefined) {
      if (!input.bankAccountNumber) {
        data.bankAccountEnc = null;
        data.bankAccountLast4 = null;
      } else {
        const acct = input.bankAccountNumber.replace(/\s+/g, '');
        if (!/^\d{6,20}$/.test(acct)) {
          throw new BadRequestException('Bank account number looks invalid.');
        }
        data.bankAccountEnc = this.crypto.encrypt(acct);
        data.bankAccountLast4 = acct.slice(-4);
      }
    }

    return data;
  }

  // ---- Upsert an employee's profile (ADMIN only — enforced in controller) ----
  async upsertProfile(id: string, input: EmployeeProfileInput) {
    const target = await this.prisma.user.findUnique({ where: { id } });
    if (
      !target ||
      !STAFF_ROLES.includes(target.role as (typeof STAFF_ROLES)[number])
    ) {
      throw new NotFoundException('Staff member not found.');
    }

    const data = this.buildProfileData(input);

    const profile = await this.prisma.employeeProfile.upsert({
      where: { userId: id },
      create: {
        userId: id,
        ...data,
      } as Prisma.EmployeeProfileUncheckedCreateInput,
      update: data,
    });

    return this.toMaskedProfile(profile);
  }

  // ---- Reveal ONE sensitive field in full (ADMIN only) ----
  // Deliberately a separate, explicit call so the full value is never in the
  // normal profile payload. `field` = 'aadhaar' | 'pan' | 'bankAccount'.
  async revealSensitive(id: string, field: 'aadhaar' | 'pan' | 'bankAccount') {
    const profile = await this.prisma.employeeProfile.findUnique({
      where: { userId: id },
    });
    if (!profile) throw new NotFoundException('Profile not found.');

    let enc: string | null;
    switch (field) {
      case 'aadhaar':
        enc = profile.aadhaarEnc;
        break;
      case 'pan':
        enc = profile.panEnc;
        break;
      case 'bankAccount':
        enc = profile.bankAccountEnc;
        break;
      default:
        throw new BadRequestException('Unknown field.');
    }

    if (!enc) return { field, value: null };
    return { field, value: this.crypto.decrypt(enc) };
  }

  // ---- Update profile / status ----
  async updateStaff(actorRole: string, id: string, dto: UpdateStaffDto) {
    const target = await this.prisma.user.findUnique({ where: { id } });
    if (!target || !this.isStaffRole(target.role)) {
      throw new NotFoundException('Staff member not found.');
    }

    // Only an admin may change a supervisor.
    if (target.role === 'SUPERVISOR' && actorRole !== 'ADMIN') {
      throw new ForbiddenException('Only an admin can modify supervisors.');
    }

    const data: Prisma.UserUncheckedUpdateInput = {};
    if (dto.fullName !== undefined) {
      const fullName = dto.fullName.trim();
      if (!fullName)
        throw new BadRequestException('Full name cannot be empty.');
      data.fullName = fullName;
    }
    if (dto.phone !== undefined) {
      data.phone = dto.phone.trim() || null;
    }
    if (dto.status !== undefined) {
      // Frontend may send uppercase (ACTIVE/INACTIVE); store lowercase.
      const status = String(dto.status).trim().toLowerCase();
      if (!['active', 'inactive', 'suspended'].includes(status)) {
        throw new BadRequestException('Invalid status.');
      }
      data.status = status;
    }

    const hasUserChanges = Object.keys(data).length > 0;
    const hasProfileChanges = dto.profile !== undefined;

    if (!hasUserChanges && !hasProfileChanges) {
      throw new BadRequestException('No changes provided.');
    }

    if (hasUserChanges) {
      await this.prisma.user.update({ where: { id }, data });
    }
    if (hasProfileChanges) {
      await this.upsertProfile(id, dto.profile as EmployeeProfileInput);
    }

    // Return the fresh, masked view.
    return this.getStaff(id);
  }

  // ---- Reset a staff member's password ----
  async resetPassword(actorRole: string, id: string, newPassword: string) {
    if (!newPassword || newPassword.length < 8) {
      throw new BadRequestException('Password must be at least 8 characters.');
    }
    const target = await this.prisma.user.findUnique({ where: { id } });
    if (!target || !this.isStaffRole(target.role)) {
      throw new NotFoundException('Staff member not found.');
    }
    if (target.role === 'SUPERVISOR' && actorRole !== 'ADMIN') {
      throw new ForbiddenException(
        'Only an admin can reset a supervisor password.',
      );
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await this.prisma.user.update({
      where: { id },
      data: { passwordHash },
    });
    return { ok: true, message: 'Password updated.' };
  }
}
