-- OpenRouter as AI provider (OpenAI-compatible API with free models).
alter table public.api_credentials drop constraint if exists api_credentials_provider_check;
alter table public.api_credentials
  add constraint api_credentials_provider_check
  check (provider in ('tavily', 'openai', 'anthropic', 'openrouter', 'other'));
