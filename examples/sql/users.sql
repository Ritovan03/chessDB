CREATE TABLE users (id INT PRIMARY KEY, name TEXT, age INT);
INSERT INTO users VALUES (1, 'Ritovan', 21);
INSERT INTO users VALUES (2, 'Alice', 24);
INSERT INTO users VALUES (3, 'Bob', 21);
SELECT name FROM users WHERE age = 21;
UPDATE users SET age = 22 WHERE id = 1;
DELETE FROM users WHERE id = 2;
SELECT name FROM users WHERE age = 21;
