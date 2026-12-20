-- Settings are updated column by column, and 0014 added this one without allowing it, so saving Settings → Organisation failed.
-- Row level security still limits changes to people with settings.manage.
grant update (require_mfa) on ims.settings to authenticated;
