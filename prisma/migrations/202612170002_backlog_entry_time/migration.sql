ALTER TABLE "tasks" ADD COLUMN "backlogEnteredAt" TIMESTAMP(3);

UPDATE "tasks" AS task
SET "backlogEnteredAt" = COALESCE(
  (SELECT event."createdAt" FROM "ActivityEvent" AS event
   WHERE event."taskId" = task."id"
     AND event."changes" ? 'sprintId'
     AND event."changes"->'sprintId'->'to' = 'null'::jsonb
   ORDER BY event."createdAt" DESC LIMIT 1),
  CURRENT_TIMESTAMP
)
WHERE task."sprintId" IS NULL;
