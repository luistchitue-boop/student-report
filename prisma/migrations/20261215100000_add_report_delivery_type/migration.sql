CREATE TYPE "ReportDeliveryType" AS ENUM ('MONTHLY', 'TRIMESTER_BULLETIN');

ALTER TABLE "ReportDelivery" ADD COLUMN "reportType" "ReportDeliveryType" NOT NULL DEFAULT 'MONTHLY';

DROP INDEX "ReportDelivery_studentId_periodStart_recipientEmail_channel_key";
CREATE UNIQUE INDEX "ReportDelivery_studentId_periodStart_recipientEmail_channel_reportType_key" ON "ReportDelivery"("studentId", "periodStart", "recipientEmail", "channel", "reportType");

CREATE INDEX "ReportDelivery_turmaId_periodStart_channel_reportType_status_idx" ON "ReportDelivery"("turmaId", "periodStart", "channel", "reportType", "status");
