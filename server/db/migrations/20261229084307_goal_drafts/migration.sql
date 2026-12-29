CREATE TABLE `goal_drafts` (
	`id` text PRIMARY KEY,
	`project` text NOT NULL,
	`revision` text NOT NULL,
	`updated` integer NOT NULL,
	`input` text
);
--> statement-breakpoint
CREATE INDEX `goal_drafts_project_updated` ON `goal_drafts` (`project`,`updated`);