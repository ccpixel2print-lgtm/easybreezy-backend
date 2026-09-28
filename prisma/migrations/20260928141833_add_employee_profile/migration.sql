-- CreateTable
CREATE TABLE "EmployeeProfile" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "dateOfBirth" TIMESTAMP(3),
    "alternatePhone" TEXT,
    "commAddressLine1" TEXT,
    "commAddressLine2" TEXT,
    "commCity" TEXT,
    "commState" TEXT,
    "commPincode" TEXT,
    "permAddressLine1" TEXT,
    "permAddressLine2" TEXT,
    "permCity" TEXT,
    "permState" TEXT,
    "permPincode" TEXT,
    "permSameAsComm" BOOLEAN NOT NULL DEFAULT false,
    "aadhaarEnc" TEXT,
    "aadhaarLast4" TEXT,
    "panEnc" TEXT,
    "panLast4" TEXT,
    "bankAccountEnc" TEXT,
    "bankAccountLast4" TEXT,
    "bankIfsc" TEXT,
    "bankName" TEXT,
    "bankBranch" TEXT,
    "accountHolderName" TEXT,
    "upiId" TEXT,
    "yearsOfExperience" INTEGER,
    "bio" TEXT,
    "joinedOn" TIMESTAMP(3),
    "emergencyContactName" TEXT,
    "emergencyContactPhone" TEXT,
    "kycStatus" TEXT NOT NULL DEFAULT 'pending',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmployeeProfile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeProfile_userId_key" ON "EmployeeProfile"("userId");

-- AddForeignKey
ALTER TABLE "EmployeeProfile" ADD CONSTRAINT "EmployeeProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
