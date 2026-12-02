alter table victorycup_diplomas
  add column revision bigint not null default 0,
  add column editable_document json;

create table victorycup_diploma_edits (
  diploma_id char(36) not null,
  revision bigint not null,
  document json not null,
  pdf longblob not null,
  category_name text not null,
  result_at datetime(3) not null,
  printed boolean not null,
  status varchar(16) not null,
  printed_at datetime(3),
  changed_at datetime(3) not null default current_timestamp(3),
  primary key (diploma_id, revision),
  foreign key (diploma_id) references victorycup_diplomas(id)
) engine=InnoDB default character set=utf8mb4;
