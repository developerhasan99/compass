-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "isOnline" BOOLEAN NOT NULL DEFAULT false,
    "scope" TEXT,
    "expires" TIMESTAMP(3),
    "accessToken" TEXT NOT NULL,
    "userId" BIGINT,
    "firstName" TEXT,
    "lastName" TEXT,
    "email" TEXT,
    "accountOwner" BOOLEAN NOT NULL DEFAULT false,
    "locale" TEXT,
    "collaborator" BOOLEAN DEFAULT false,
    "emailVerified" BOOLEAN DEFAULT false,
    "refreshToken" TEXT,
    "refreshTokenExpires" TIMESTAMP(3),

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Quiz" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "marketId" TEXT,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "definition" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Quiz_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Response" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "quizId" TEXT NOT NULL,
    "marketId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),
    "email" TEXT,
    "path" TEXT[],
    "answers" JSONB NOT NULL,
    "scores" JSONB NOT NULL DEFAULT '{}',
    "tags" TEXT[],
    "recommended" TEXT[],

    CONSTRAINT "Response_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuizOrder" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "responseId" TEXT NOT NULL,
    "quizId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "totalShop" DECIMAL(12,2) NOT NULL,

    CONSTRAINT "QuizOrder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Quiz_shop_idx" ON "Quiz"("shop");

-- CreateIndex
CREATE INDEX "Response_shop_quizId_createdAt_idx" ON "Response"("shop", "quizId", "createdAt");

-- CreateIndex
CREATE INDEX "QuizOrder_shop_createdAt_idx" ON "QuizOrder"("shop", "createdAt");

