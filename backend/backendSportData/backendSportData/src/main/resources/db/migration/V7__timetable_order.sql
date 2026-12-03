create table victorycup_timetable (
  id int not null primary key,
  revision bigint not null,
  category_order json not null
) engine=InnoDB default character set=utf8mb4;

insert into victorycup_timetable (id, revision, category_order) values (1, 0, json_object());
