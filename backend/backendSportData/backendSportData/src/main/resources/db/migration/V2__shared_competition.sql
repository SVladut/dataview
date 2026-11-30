alter table victorycup_registrations
  add column revision bigint not null default 1,
  add column statistics json;

create table victorycup_displays (
  tatami varchar(32) primary key,
  revision bigint not null default 1,
  document json not null
) engine=InnoDB default character set=utf8mb4;
