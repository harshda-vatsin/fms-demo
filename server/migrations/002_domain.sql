-- Phase 2: every module's data lives in Postgres. One table per collection (typed collections):
-- real columns for the keys that are queried and joined on, the full record in `data`.
-- `ord` keeps the array order the screens rely on (newest-first lists use a sparse, shrinking key, so adding a row writes one row).

create table d_branches (
  id text primary key,
  ord bigint not null,
  trip_id text,
  vehicle_id text,
  driver_id text,
  status text,
  data jsonb not null
);
create index d_branches_ord on d_branches (ord);
create index d_branches_trip on d_branches (trip_id) where trip_id is not null;
create index d_branches_vehicle on d_branches (vehicle_id) where vehicle_id is not null;
create index d_branches_driver on d_branches (driver_id) where driver_id is not null;
alter table d_branches enable row level security;   -- no policies: the public Supabase API can read nothing

create table d_locations (
  id text primary key,
  ord bigint not null,
  trip_id text,
  vehicle_id text,
  driver_id text,
  status text,
  data jsonb not null
);
create index d_locations_ord on d_locations (ord);
create index d_locations_trip on d_locations (trip_id) where trip_id is not null;
create index d_locations_vehicle on d_locations (vehicle_id) where vehicle_id is not null;
create index d_locations_driver on d_locations (driver_id) where driver_id is not null;
alter table d_locations enable row level security;   -- no policies: the public Supabase API can read nothing

create table d_vendors (
  id text primary key,
  ord bigint not null,
  trip_id text,
  vehicle_id text,
  driver_id text,
  status text,
  data jsonb not null
);
create index d_vendors_ord on d_vendors (ord);
create index d_vendors_trip on d_vendors (trip_id) where trip_id is not null;
create index d_vendors_vehicle on d_vendors (vehicle_id) where vehicle_id is not null;
create index d_vendors_driver on d_vendors (driver_id) where driver_id is not null;
alter table d_vendors enable row level security;   -- no policies: the public Supabase API can read nothing

create table d_vehicles (
  id text primary key,
  ord bigint not null,
  trip_id text,
  vehicle_id text,
  driver_id text,
  status text,
  data jsonb not null
);
create index d_vehicles_ord on d_vehicles (ord);
create index d_vehicles_trip on d_vehicles (trip_id) where trip_id is not null;
create index d_vehicles_vehicle on d_vehicles (vehicle_id) where vehicle_id is not null;
create index d_vehicles_driver on d_vehicles (driver_id) where driver_id is not null;
alter table d_vehicles enable row level security;   -- no policies: the public Supabase API can read nothing

create table d_vehicle_day (
  id text primary key,
  ord bigint not null,
  trip_id text,
  vehicle_id text,
  driver_id text,
  status text,
  data jsonb not null
);
create index d_vehicle_day_ord on d_vehicle_day (ord);
create index d_vehicle_day_trip on d_vehicle_day (trip_id) where trip_id is not null;
create index d_vehicle_day_vehicle on d_vehicle_day (vehicle_id) where vehicle_id is not null;
create index d_vehicle_day_driver on d_vehicle_day (driver_id) where driver_id is not null;
alter table d_vehicle_day enable row level security;   -- no policies: the public Supabase API can read nothing

create table d_drivers (
  id text primary key,
  ord bigint not null,
  trip_id text,
  vehicle_id text,
  driver_id text,
  status text,
  data jsonb not null
);
create index d_drivers_ord on d_drivers (ord);
create index d_drivers_trip on d_drivers (trip_id) where trip_id is not null;
create index d_drivers_vehicle on d_drivers (vehicle_id) where vehicle_id is not null;
create index d_drivers_driver on d_drivers (driver_id) where driver_id is not null;
alter table d_drivers enable row level security;   -- no policies: the public Supabase API can read nothing

create table d_docs (
  id text primary key,
  ord bigint not null,
  trip_id text,
  vehicle_id text,
  driver_id text,
  status text,
  data jsonb not null
);
create index d_docs_ord on d_docs (ord);
create index d_docs_trip on d_docs (trip_id) where trip_id is not null;
create index d_docs_vehicle on d_docs (vehicle_id) where vehicle_id is not null;
create index d_docs_driver on d_docs (driver_id) where driver_id is not null;
alter table d_docs enable row level security;   -- no policies: the public Supabase API can read nothing

create table d_attendance (
  id text primary key,
  ord bigint not null,
  trip_id text,
  vehicle_id text,
  driver_id text,
  status text,
  data jsonb not null
);
create index d_attendance_ord on d_attendance (ord);
create index d_attendance_trip on d_attendance (trip_id) where trip_id is not null;
create index d_attendance_vehicle on d_attendance (vehicle_id) where vehicle_id is not null;
create index d_attendance_driver on d_attendance (driver_id) where driver_id is not null;
alter table d_attendance enable row level security;   -- no policies: the public Supabase API can read nothing

create table d_trips (
  id text primary key,
  ord bigint not null,
  trip_id text,
  vehicle_id text,
  driver_id text,
  status text,
  data jsonb not null
);
create index d_trips_ord on d_trips (ord);
create index d_trips_trip on d_trips (trip_id) where trip_id is not null;
create index d_trips_vehicle on d_trips (vehicle_id) where vehicle_id is not null;
create index d_trips_driver on d_trips (driver_id) where driver_id is not null;
alter table d_trips enable row level security;   -- no policies: the public Supabase API can read nothing

create table d_erp_dcs (
  id text primary key,
  ord bigint not null,
  trip_id text,
  vehicle_id text,
  driver_id text,
  status text,
  data jsonb not null
);
create index d_erp_dcs_ord on d_erp_dcs (ord);
create index d_erp_dcs_trip on d_erp_dcs (trip_id) where trip_id is not null;
create index d_erp_dcs_vehicle on d_erp_dcs (vehicle_id) where vehicle_id is not null;
create index d_erp_dcs_driver on d_erp_dcs (driver_id) where driver_id is not null;
alter table d_erp_dcs enable row level security;   -- no policies: the public Supabase API can read nothing

create table d_expenses (
  id text primary key,
  ord bigint not null,
  trip_id text,
  vehicle_id text,
  driver_id text,
  status text,
  data jsonb not null
);
create index d_expenses_ord on d_expenses (ord);
create index d_expenses_trip on d_expenses (trip_id) where trip_id is not null;
create index d_expenses_vehicle on d_expenses (vehicle_id) where vehicle_id is not null;
create index d_expenses_driver on d_expenses (driver_id) where driver_id is not null;
alter table d_expenses enable row level security;   -- no policies: the public Supabase API can read nothing

create table d_feed (
  id text primary key,
  ord bigint not null,
  trip_id text,
  vehicle_id text,
  driver_id text,
  status text,
  data jsonb not null
);
create index d_feed_ord on d_feed (ord);
create index d_feed_trip on d_feed (trip_id) where trip_id is not null;
create index d_feed_vehicle on d_feed (vehicle_id) where vehicle_id is not null;
create index d_feed_driver on d_feed (driver_id) where driver_id is not null;
alter table d_feed enable row level security;   -- no policies: the public Supabase API can read nothing

create table d_advances (
  id text primary key,
  ord bigint not null,
  trip_id text,
  vehicle_id text,
  driver_id text,
  status text,
  data jsonb not null
);
create index d_advances_ord on d_advances (ord);
create index d_advances_trip on d_advances (trip_id) where trip_id is not null;
create index d_advances_vehicle on d_advances (vehicle_id) where vehicle_id is not null;
create index d_advances_driver on d_advances (driver_id) where driver_id is not null;
alter table d_advances enable row level security;   -- no policies: the public Supabase API can read nothing

create table d_approvals (
  id text primary key,
  ord bigint not null,
  trip_id text,
  vehicle_id text,
  driver_id text,
  status text,
  data jsonb not null
);
create index d_approvals_ord on d_approvals (ord);
create index d_approvals_trip on d_approvals (trip_id) where trip_id is not null;
create index d_approvals_vehicle on d_approvals (vehicle_id) where vehicle_id is not null;
create index d_approvals_driver on d_approvals (driver_id) where driver_id is not null;
alter table d_approvals enable row level security;   -- no policies: the public Supabase API can read nothing

create table d_pm_schedules (
  id text primary key,
  ord bigint not null,
  trip_id text,
  vehicle_id text,
  driver_id text,
  status text,
  data jsonb not null
);
create index d_pm_schedules_ord on d_pm_schedules (ord);
create index d_pm_schedules_trip on d_pm_schedules (trip_id) where trip_id is not null;
create index d_pm_schedules_vehicle on d_pm_schedules (vehicle_id) where vehicle_id is not null;
create index d_pm_schedules_driver on d_pm_schedules (driver_id) where driver_id is not null;
alter table d_pm_schedules enable row level security;   -- no policies: the public Supabase API can read nothing

create table d_maintenance (
  id text primary key,
  ord bigint not null,
  trip_id text,
  vehicle_id text,
  driver_id text,
  status text,
  data jsonb not null
);
create index d_maintenance_ord on d_maintenance (ord);
create index d_maintenance_trip on d_maintenance (trip_id) where trip_id is not null;
create index d_maintenance_vehicle on d_maintenance (vehicle_id) where vehicle_id is not null;
create index d_maintenance_driver on d_maintenance (driver_id) where driver_id is not null;
alter table d_maintenance enable row level security;   -- no policies: the public Supabase API can read nothing

create table d_accidents (
  id text primary key,
  ord bigint not null,
  trip_id text,
  vehicle_id text,
  driver_id text,
  status text,
  data jsonb not null
);
create index d_accidents_ord on d_accidents (ord);
create index d_accidents_trip on d_accidents (trip_id) where trip_id is not null;
create index d_accidents_vehicle on d_accidents (vehicle_id) where vehicle_id is not null;
create index d_accidents_driver on d_accidents (driver_id) where driver_id is not null;
alter table d_accidents enable row level security;   -- no policies: the public Supabase API can read nothing

create table d_tyres (
  id text primary key,
  ord bigint not null,
  trip_id text,
  vehicle_id text,
  driver_id text,
  status text,
  data jsonb not null
);
create index d_tyres_ord on d_tyres (ord);
create index d_tyres_trip on d_tyres (trip_id) where trip_id is not null;
create index d_tyres_vehicle on d_tyres (vehicle_id) where vehicle_id is not null;
create index d_tyres_driver on d_tyres (driver_id) where driver_id is not null;
alter table d_tyres enable row level security;   -- no policies: the public Supabase API can read nothing

create table d_job_cards (
  id text primary key,
  ord bigint not null,
  trip_id text,
  vehicle_id text,
  driver_id text,
  status text,
  data jsonb not null
);
create index d_job_cards_ord on d_job_cards (ord);
create index d_job_cards_trip on d_job_cards (trip_id) where trip_id is not null;
create index d_job_cards_vehicle on d_job_cards (vehicle_id) where vehicle_id is not null;
create index d_job_cards_driver on d_job_cards (driver_id) where driver_id is not null;
alter table d_job_cards enable row level security;   -- no policies: the public Supabase API can read nothing

create table d_items (
  id text primary key,
  ord bigint not null,
  trip_id text,
  vehicle_id text,
  driver_id text,
  status text,
  data jsonb not null
);
create index d_items_ord on d_items (ord);
create index d_items_trip on d_items (trip_id) where trip_id is not null;
create index d_items_vehicle on d_items (vehicle_id) where vehicle_id is not null;
create index d_items_driver on d_items (driver_id) where driver_id is not null;
alter table d_items enable row level security;   -- no policies: the public Supabase API can read nothing

create table d_stock (
  id text primary key,
  ord bigint not null,
  trip_id text,
  vehicle_id text,
  driver_id text,
  status text,
  data jsonb not null
);
create index d_stock_ord on d_stock (ord);
create index d_stock_trip on d_stock (trip_id) where trip_id is not null;
create index d_stock_vehicle on d_stock (vehicle_id) where vehicle_id is not null;
create index d_stock_driver on d_stock (driver_id) where driver_id is not null;
alter table d_stock enable row level security;   -- no policies: the public Supabase API can read nothing

create table d_integration_events (
  id text primary key,
  ord bigint not null,
  trip_id text,
  vehicle_id text,
  driver_id text,
  status text,
  data jsonb not null
);
create index d_integration_events_ord on d_integration_events (ord);
create index d_integration_events_trip on d_integration_events (trip_id) where trip_id is not null;
create index d_integration_events_vehicle on d_integration_events (vehicle_id) where vehicle_id is not null;
create index d_integration_events_driver on d_integration_events (driver_id) where driver_id is not null;
alter table d_integration_events enable row level security;   -- no policies: the public Supabase API can read nothing

create table d_integration_health (
  id text primary key,
  ord bigint not null,
  trip_id text,
  vehicle_id text,
  driver_id text,
  status text,
  data jsonb not null
);
create index d_integration_health_ord on d_integration_health (ord);
create index d_integration_health_trip on d_integration_health (trip_id) where trip_id is not null;
create index d_integration_health_vehicle on d_integration_health (vehicle_id) where vehicle_id is not null;
create index d_integration_health_driver on d_integration_health (driver_id) where driver_id is not null;
alter table d_integration_health enable row level security;   -- no policies: the public Supabase API can read nothing

create table d_api_clients (
  id text primary key,
  ord bigint not null,
  trip_id text,
  vehicle_id text,
  driver_id text,
  status text,
  data jsonb not null
);
create index d_api_clients_ord on d_api_clients (ord);
create index d_api_clients_trip on d_api_clients (trip_id) where trip_id is not null;
create index d_api_clients_vehicle on d_api_clients (vehicle_id) where vehicle_id is not null;
create index d_api_clients_driver on d_api_clients (driver_id) where driver_id is not null;
alter table d_api_clients enable row level security;   -- no policies: the public Supabase API can read nothing

create table d_api_calls (
  id text primary key,
  ord bigint not null,
  trip_id text,
  vehicle_id text,
  driver_id text,
  status text,
  data jsonb not null
);
create index d_api_calls_ord on d_api_calls (ord);
create index d_api_calls_trip on d_api_calls (trip_id) where trip_id is not null;
create index d_api_calls_vehicle on d_api_calls (vehicle_id) where vehicle_id is not null;
create index d_api_calls_driver on d_api_calls (driver_id) where driver_id is not null;
alter table d_api_calls enable row level security;   -- no policies: the public Supabase API can read nothing

create table d_webhooks (
  id text primary key,
  ord bigint not null,
  trip_id text,
  vehicle_id text,
  driver_id text,
  status text,
  data jsonb not null
);
create index d_webhooks_ord on d_webhooks (ord);
create index d_webhooks_trip on d_webhooks (trip_id) where trip_id is not null;
create index d_webhooks_vehicle on d_webhooks (vehicle_id) where vehicle_id is not null;
create index d_webhooks_driver on d_webhooks (driver_id) where driver_id is not null;
alter table d_webhooks enable row level security;   -- no policies: the public Supabase API can read nothing

create table d_offline_events (
  id text primary key,
  ord bigint not null,
  trip_id text,
  vehicle_id text,
  driver_id text,
  status text,
  data jsonb not null
);
create index d_offline_events_ord on d_offline_events (ord);
create index d_offline_events_trip on d_offline_events (trip_id) where trip_id is not null;
create index d_offline_events_vehicle on d_offline_events (vehicle_id) where vehicle_id is not null;
create index d_offline_events_driver on d_offline_events (driver_id) where driver_id is not null;
alter table d_offline_events enable row level security;   -- no policies: the public Supabase API can read nothing

create table d_notifications (
  id text primary key,
  ord bigint not null,
  trip_id text,
  vehicle_id text,
  driver_id text,
  status text,
  data jsonb not null
);
create index d_notifications_ord on d_notifications (ord);
create index d_notifications_trip on d_notifications (trip_id) where trip_id is not null;
create index d_notifications_vehicle on d_notifications (vehicle_id) where vehicle_id is not null;
create index d_notifications_driver on d_notifications (driver_id) where driver_id is not null;
alter table d_notifications enable row level security;   -- no policies: the public Supabase API can read nothing

create table d_ai_flags (
  id text primary key,
  ord bigint not null,
  trip_id text,
  vehicle_id text,
  driver_id text,
  status text,
  data jsonb not null
);
create index d_ai_flags_ord on d_ai_flags (ord);
create index d_ai_flags_trip on d_ai_flags (trip_id) where trip_id is not null;
create index d_ai_flags_vehicle on d_ai_flags (vehicle_id) where vehicle_id is not null;
create index d_ai_flags_driver on d_ai_flags (driver_id) where driver_id is not null;
alter table d_ai_flags enable row level security;   -- no policies: the public Supabase API can read nothing

create table d_ocr_docs (
  id text primary key,
  ord bigint not null,
  trip_id text,
  vehicle_id text,
  driver_id text,
  status text,
  data jsonb not null
);
create index d_ocr_docs_ord on d_ocr_docs (ord);
create index d_ocr_docs_trip on d_ocr_docs (trip_id) where trip_id is not null;
create index d_ocr_docs_vehicle on d_ocr_docs (vehicle_id) where vehicle_id is not null;
create index d_ocr_docs_driver on d_ocr_docs (driver_id) where driver_id is not null;
alter table d_ocr_docs enable row level security;   -- no policies: the public Supabase API can read nothing

create table d_audit (
  id text primary key,
  ord bigint not null,
  trip_id text,
  vehicle_id text,
  driver_id text,
  status text,
  data jsonb not null
);
create index d_audit_ord on d_audit (ord);
create index d_audit_trip on d_audit (trip_id) where trip_id is not null;
create index d_audit_vehicle on d_audit (vehicle_id) where vehicle_id is not null;
create index d_audit_driver on d_audit (driver_id) where driver_id is not null;
alter table d_audit enable row level security;   -- no policies: the public Supabase API can read nothing
