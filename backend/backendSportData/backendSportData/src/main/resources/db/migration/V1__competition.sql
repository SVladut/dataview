create table victorycup_registrations (
  id smallint primary key check (id = 1),
  document json not null,
  updated_at datetime(3) not null default current_timestamp(3)
) engine=InnoDB default character set=utf8mb4;

create table victorycup_category_state (
  category_id varchar(40) primary key,
  revision bigint not null default 0,
  document json not null,
  updated_at datetime(3) not null default current_timestamp(3)
) engine=InnoDB default character set=utf8mb4;

create table victorycup_diplomas (
  id char(36) primary key,
  category_id varchar(40) not null,
  category_name text not null,
  podium_key char(64) not null,
  result_at datetime(3) not null,
  pdf longblob not null,
  active boolean not null default true,
  printed boolean not null default false,
  status varchar(16) not null default 'pending'
    check (status in ('pending','claimed','printing','printed','review','superseded')),
  claim_token char(36),
  lease_until datetime(3),
  printed_at datetime(3),
  print_error text,
  created_at datetime(3) not null default current_timestamp(3),
  active_category varchar(40) generated always as (case when active then category_id else null end) stored,
  foreign key (category_id) references victorycup_category_state(category_id),
  unique key diploma_version (category_id, podium_key),
  unique key one_active_diploma_per_category (active_category),
  key diploma_print_queue (active, printed, created_at)
) engine=InnoDB default character set=utf8mb4;
