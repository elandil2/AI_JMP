-- Allow the admin-only comparison model Gemini 4 Hydrogen; existing model choices stay valid.
alter table public.batches
  drop constraint batches_model_check,
  add constraint batches_model_check
  check (model in ('gemini-2.5-flash', 'gemini-3.7-flash', 'gemini-3.8-flash', 'gemini-4-hydrogen'));

alter table public.generation_events
  drop constraint generation_events_model_check,
  add constraint generation_events_model_check
  check (model in ('gemini-2.5-flash', 'gemini-3.7-flash', 'gemini-3.8-flash', 'gemini-4-hydrogen'));
