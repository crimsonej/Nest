-- When the real exam for a question bank happens, so students see a countdown.
alter table public.exam_banks
  add column if not exists exam_at timestamptz,
  add column if not exists exam_venue text,
  add column if not exists exam_duration_minutes integer check (exam_duration_minutes is null or exam_duration_minutes between 5 and 600);
