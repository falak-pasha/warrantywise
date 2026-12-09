-- =====================================================================
-- WarrantyWise – run the email reminder function EVERY DAY
-- Run this ONLY AFTER the Edge Function "send-expiry-alerts" is deployed
-- and its secrets are set (see README → "Email reminders").
--
-- BEFORE running: replace  PASTE-YOUR-CRON-SECRET-HERE  below with the
-- SAME value you saved as the CRON_SECRET secret of the Edge Function.
-- (This file stays on your computer – do NOT commit the real secret.)
-- =====================================================================

-- pg_cron = timer inside the database.  pg_net = lets SQL call a web address.
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Store the project URL and secret in Supabase Vault (encrypted storage),
-- so they are not written in plain text inside the cron job.
delete from vault.secrets where name in ('project_url', 'cron_secret');
select vault.create_secret('https://utqavhfccibocmibbtnq.supabase.co', 'project_url');
select vault.create_secret('PASTE-YOUR-CRON-SECRET-HERE', 'cron_secret');

-- Every day at 08:00 UTC ("0 8 * * *" = minute 0, hour 8, every day)
-- call the Edge Function. Running this again just updates the same job.
select cron.schedule(
  'send-expiry-alerts-daily',
  '0 8 * * *',
  $$
  select net.http_post(
    url     := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url')
               || '/functions/v1/send-expiry-alerts',
    headers := jsonb_build_object(
                 'Content-Type', 'application/json',
                 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
               ),
    body    := '{}'::jsonb
  );
  $$
);


-- =====================================================================
-- ONE-CLICK MANUAL TEST
-- Select ONLY the lines below (from "select net.http_post" to the ";")
-- and press Run. It calls the function right now.
-- =====================================================================
-- select net.http_post(
--   url     := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url')
--              || '/functions/v1/send-expiry-alerts',
--   headers := jsonb_build_object(
--                'Content-Type', 'application/json',
--                'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
--   body    := '{}'::jsonb
-- );
--
-- Then, after ~5 seconds, see the answer:
-- select status_code, content from net._http_response order by created desc limit 1;
--
-- See the scheduled job:            select * from cron.job;
-- See when it ran:                  select * from cron.job_run_details order by start_time desc limit 5;
-- See which emails were sent:       select * from public.alert_log order by sent_at desc;
-- Stop the daily job:               select cron.unschedule('send-expiry-alerts-daily');
