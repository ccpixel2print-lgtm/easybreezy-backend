-- AlterTable
ALTER TABLE "EmployeeProfile" ADD COLUMN     "gender" TEXT,
ADD COLUMN     "skills" TEXT[] DEFAULT ARRAY[]::TEXT[];

