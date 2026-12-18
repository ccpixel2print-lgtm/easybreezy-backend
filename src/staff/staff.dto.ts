// Plain interfaces used for typing request bodies.
// Validation is done manually in the service (matching the auth module style).

export interface EmployeeProfileInput {
  dateOfBirth?: string; // ISO date, e.g. "1990-05-21"
  alternatePhone?: string;
  gender?: string;
  skills?: string[];

  commAddressLine1?: string;
  commAddressLine2?: string;
  commCity?: string;
  commState?: string;
  commPincode?: string;

  permAddressLine1?: string;
  permAddressLine2?: string;
  permCity?: string;
  permState?: string;
  permPincode?: string;
  permSameAsComm?: boolean;

  aadhaar?: string; // raw; encrypted in the service
  pan?: string; // raw; encrypted in the service
  bankAccountNumber?: string; // raw; encrypted in the service
  bankIfsc?: string;
  bankName?: string;
  bankBranch?: string;
  accountHolderName?: string;
  upiId?: string;

  yearsOfExperience?: number;
  bio?: string;
  joinedOn?: string; // ISO date

  emergencyContactName?: string;
  emergencyContactPhone?: string;

  kycStatus?: 'pending' | 'verified' | 'rejected';
}

export interface CreateStaffDto {
  fullName: string;
  email: string;
  phone?: string;
  role: 'EMPLOYEE' | 'SUPERVISOR';
  password: string;
  profile?: EmployeeProfileInput;
}

export interface UpdateStaffDto {
  fullName?: string;
  phone?: string;
  // Case-insensitive; the service normalizes to lowercase.
  status?:
    'active' | 'inactive' | 'suspended' | 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
  profile?: EmployeeProfileInput;
}
