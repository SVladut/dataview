create table victorycup_athlete_adjustments (
    category_id varchar(40) not null,
    athlete_id varchar(128) not null,
    team_id varchar(128) not null default '',
    destination_id varchar(40),
    name varchar(240),
    club varchar(240),
    primary key (category_id, athlete_id, team_id)
) engine=InnoDB default character set=utf8mb4 collate=utf8mb4_bin;
