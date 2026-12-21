-- Test fixture: a migration that fails part-way.
CREATE TABLE broken (id UUID PRIMARY KEY);
SELECT this_is_not_valid_sql FROM nowhere;
