alter table victorycup_category_state
  add column parent_category_id varchar(40),
  add constraint category_group_parent foreign key (parent_category_id)
    references victorycup_category_state (category_id);
