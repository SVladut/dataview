create table feedback (
    id bigint unsigned not null auto_increment primary key,
    request_id char(36) character set ascii collate ascii_bin not null unique,
    event_name varchar(80) not null,
    rol varchar(32) not null,
    rating tinyint unsigned not null check (rating between 1 and 5),
    ease varchar(32) not null,
    liked text,
    disliked text,
    recommendations text,
    recommend varchar(8) not null,
    created_at timestamp not null default current_timestamp
) engine=InnoDB default charset=utf8mb4;
