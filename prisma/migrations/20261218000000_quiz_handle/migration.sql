-- AlterTable
ALTER TABLE "Quiz" ADD COLUMN "handle" TEXT;

-- CreateIndex (NULLs never collide: quizzes without a handle are unaffected)
CREATE UNIQUE INDEX "Quiz_shop_handle_key" ON "Quiz"("shop", "handle");
