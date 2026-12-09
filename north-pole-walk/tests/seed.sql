-- Test data for `npm test`. Loaded into a throwaway local D1 (tests/.state), never a real database.
INSERT INTO users (id, email, name, picture) VALUES
  ('test-a', 'a@example.test', 'Test Walker', NULL),
  ('test-b', 'b@example.test', 'Second Friend', NULL);
INSERT INTO sessions (token, user_id, expires_at) VALUES
  ('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'test-a', '2099-01-01 00:00:00'),
  ('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'test-b', '2099-01-01 00:00:00');
INSERT INTO teams (id, name, invite_code, journey_id, created_by) VALUES ('team-office', 'Office Walkers', 'OFFICE1', 'north-pole', 'test-a');
INSERT INTO team_members (team_id, user_id) VALUES ('team-office', 'test-a'), ('team-office', 'test-b');
INSERT INTO mile_entries (team_id, user_id, miles, note, logged_at) VALUES ('team-office', 'test-a', 2, 'lunch walk', datetime('now', '-1 day'));
