alter table victorycup_athlete_adjustments
    add column removed boolean not null default false,
    add column added boolean not null default false;
