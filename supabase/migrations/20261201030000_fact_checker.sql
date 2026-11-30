-- Fact-checker: a third AI assistant, fixed to Google Gemini with Google Search, that checks
-- question answers against web sources (Huawei documentation first). It only flags: doubtful
-- questions go back to "Needs review" with the sources and the answer they point to.

alter table public.ai_assistants drop constraint if exists ai_assistants_id_check;
alter table public.ai_assistants add constraint ai_assistants_id_check check (id in ('chela', 'crimson', 'factcheck'));

insert into public.ai_assistants (id, display_name, provider, model, instructions, allowed, forbidden, daily_limit, max_reply_tokens, temperature, autopilot_enabled)
values (
  'factcheck', 'Fact-checker', 'gemini', 'gemini-2.5-flash',
  'You check objective exam questions for vendor certification courses (such as Huawei HCIA-Datacom) against reliable sources found with Google Search.',
  'Prefer official vendor documentation (support.huawei.com, e.huawei.com, Huawei Learning and HCIA course material), RFCs and standards bodies (IETF, IEEE), then reputable textbooks and university pages.',
  'Do not trust exam dump or brain-dump sites, forums or answer-sharing sites as proof. Do not guess: when reliable sources do not settle it, say it cannot be verified.',
  300, 1500, 0, true
)
on conflict (id) do nothing;

alter table public.exam_questions add column if not exists fact_status text check (fact_status in ('confirmed', 'doubtful', 'unverifiable'));
alter table public.exam_questions add column if not exists fact_note text;
alter table public.exam_questions add column if not exists fact_sources jsonb;
alter table public.exam_questions add column if not exists fact_suggested jsonb;
alter table public.exam_questions add column if not exists fact_checked_at timestamptz;
