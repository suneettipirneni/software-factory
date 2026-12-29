CREATE TABLE `events` (
	`job` text NOT NULL,
	`seq` integer NOT NULL,
	`body` text NOT NULL,
	CONSTRAINT `events_pk` PRIMARY KEY(`job`, `seq`)
);
--> statement-breakpoint
CREATE TABLE `jobs` (
	`id` text PRIMARY KEY,
	`thread` text,
	`access` text NOT NULL,
	`outcome` text NOT NULL,
	`started` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `tickets` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`body` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `schedule` (
	`id` text PRIMARY KEY,
	`due` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `state` (
	`name` text PRIMARY KEY,
	`body` text NOT NULL
);
