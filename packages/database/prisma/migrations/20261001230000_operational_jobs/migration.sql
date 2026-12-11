CREATE TABLE "operational_job_states" (
  "name" VARCHAR(80) PRIMARY KEY, "status" VARCHAR(20) NOT NULL,
  "started_at" TIMESTAMPTZ(3) NOT NULL, "finished_at" TIMESTAMPTZ(3), "duration_ms" INTEGER,
  "consecutive_failures" INTEGER NOT NULL DEFAULT 0, "last_error" VARCHAR(80)
);
