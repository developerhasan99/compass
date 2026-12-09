-- AlterTable
ALTER TABLE "Quiz" ADD COLUMN "draft" JSONB;
ALTER TABLE "Quiz" ADD COLUMN "publishedAt" TIMESTAMP(3);
-- Quizzes that exist today are imports already live on the storefront.
UPDATE "Quiz" SET "publishedAt" = "updatedAt";
