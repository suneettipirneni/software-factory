CREATE TABLE `session_admissions` (
	`source` integer PRIMARY KEY,
	`job` text NOT NULL UNIQUE,
	`body` text NOT NULL
);
