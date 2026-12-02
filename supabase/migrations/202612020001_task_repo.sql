-- Add repository binding per task/quest for independent developer OAuth verification
ALTER TABLE IF EXISTS tasks
  ADD COLUMN IF NOT EXISTS repo TEXT;
