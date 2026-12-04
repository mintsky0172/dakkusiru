alter table public.shop_packs
  add column if not exists ai_used boolean;

comment on column public.shop_packs.ai_used is
  'Whether generative AI was used to create pack assets. NULL means unverified.';
