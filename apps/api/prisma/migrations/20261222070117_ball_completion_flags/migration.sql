-- AlterTable
ALTER TABLE "balls" ADD COLUMN     "innings_completed" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "match_completed" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "over_completed" BOOLEAN NOT NULL DEFAULT false;
