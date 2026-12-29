-- scripts/business-import-catalog.js looks a tenant up by its slug with the service role.
-- Databases that do not expose new tables automatically (see auto_expose_new_tables in
-- config.toml) need this grant. Where the role already has it, nothing changes.
grant select on table public.organizations to service_role;
