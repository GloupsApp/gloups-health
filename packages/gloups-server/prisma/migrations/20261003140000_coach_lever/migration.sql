CREATE TABLE "CoachLever" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "weekOf" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "target" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CoachLever_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CoachLever_userId_weekOf_key" ON "CoachLever"("userId", "weekOf");

ALTER TABLE "CoachLever" ADD CONSTRAINT "CoachLever_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
