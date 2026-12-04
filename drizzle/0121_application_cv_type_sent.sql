ALTER TABLE "applications" ADD COLUMN "cv_type_sent" varchar(16);--> statement-breakpoint
-- "cv_sent_through" held two things: the Resume tab's document type and the
-- channel the assistant writes. The types move to the new column and the
-- channels stay where they are.
UPDATE "applications" SET "cv_type_sent" = "cv_sent_through", "cv_sent_through" = NULL WHERE "cv_sent_through" IN ('resume', 'cv');--> statement-breakpoint
-- A channel written over a recorded version took the type with it. Such a row
-- read as a resume until now, since everything that was not "cv" did, so it
-- keeps reading as one. A channel with no version beside it recorded no
-- document and gets no type.
UPDATE "applications" SET "cv_type_sent" = 'resume' WHERE "cv_type_sent" IS NULL AND "cv_version_sent" IS NOT NULL;
