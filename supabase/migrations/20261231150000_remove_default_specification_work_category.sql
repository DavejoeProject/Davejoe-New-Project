-- Specification work category is project-specific data and must not silently default to painting.
alter table public.project_specifications
  alter column work_category drop default,
  alter column work_category drop not null;
