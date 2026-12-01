create table victorycup_split_history (
  category_id varchar(40) not null,
  revision bigint not null,
  document json not null,
  archived_at datetime(3) not null default current_timestamp(3),
  primary key (category_id, revision),
  foreign key (category_id) references victorycup_category_state(category_id)
) engine=InnoDB default character set=utf8mb4;
