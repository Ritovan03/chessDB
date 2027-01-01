# Starter SQL queries

Start the workbench with `npm run build` followed by `npm start`, then open `http://127.0.0.1:3000`. Run each command separately in the SQL editor. These examples use a fresh database and synthetic data.

## Users

```sql
CREATE TABLE users (id INT PRIMARY KEY, name TEXT, age INT);
```

```sql
INSERT INTO users VALUES (1, 'Ada', 21);
```

```sql
INSERT INTO users VALUES (2, 'Bob', 24);
```

```sql
SELECT * FROM users;
```

```sql
UPDATE users SET age = 22 WHERE id = 1;
```

```sql
SELECT name, age FROM users WHERE id = 1;
```

Click Ada's age in the result, then use the **Version** picker to inspect its earlier value.

## Books

```sql
CREATE TABLE books (id INT PRIMARY KEY, title TEXT, available BOOLEAN);
```

```sql
INSERT INTO books VALUES (1, 'Chess Basics', TRUE);
```

```sql
INSERT INTO books VALUES (2, 'Endgame Practice', FALSE);
```

```sql
SELECT title FROM books WHERE available = TRUE;
```

```sql
UPDATE books SET available = TRUE WHERE id = 2;
```

```sql
SELECT * FROM books WHERE available = TRUE;
```

## Tasks

```sql
CREATE TABLE tasks (id INT PRIMARY KEY, description TEXT, done BOOLEAN);
```

```sql
INSERT INTO tasks VALUES (1, 'Review a game', FALSE);
```

```sql
INSERT INTO tasks VALUES (2, 'Practice tactics', TRUE);
```

```sql
SELECT description FROM tasks WHERE done = FALSE;
```

```sql
DELETE FROM tasks WHERE id = 2;
```

```sql
SELECT * FROM tasks;
```

For the supported SQL syntax and CLI usage, see [Local SQL](local-sql.md).
