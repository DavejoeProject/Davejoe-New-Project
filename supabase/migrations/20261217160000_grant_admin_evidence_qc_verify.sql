-- Give the Admin role the existing evidence QC verification permission.
-- The QC RPC still enforces active staff status, project authorization and separation of duties.
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles AS r
JOIN public.permissions AS p
  ON p.code = 'evidence.qc_verify'
WHERE lower(r.slug) = 'admin'
  AND NOT EXISTS (
    SELECT 1
    FROM public.role_permissions AS existing
    WHERE existing.role_id = r.id
      AND existing.permission_id = p.id
  );
