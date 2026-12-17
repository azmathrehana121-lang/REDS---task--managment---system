CREATE TYPE "UserRole" AS ENUM ('admin', 'teamlead', 'employee');

ALTER TABLE "users" ALTER COLUMN "role" DROP DEFAULT;
ALTER TABLE "users" ALTER COLUMN "role" TYPE "UserRole"
USING (
  CASE
    WHEN "role" = 'OPERATOR' THEN 'employee'
    ELSE lower("role")
  END
)::"UserRole";
ALTER TABLE "users" ALTER COLUMN "role" SET DEFAULT 'employee';
