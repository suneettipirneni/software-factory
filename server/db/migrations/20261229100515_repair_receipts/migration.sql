CREATE TABLE `repair_receipts` (
	`id` text PRIMARY KEY,
	`project` text NOT NULL,
	`root` text NOT NULL,
	`branch` text NOT NULL,
	`head` text NOT NULL,
	`digest` text NOT NULL,
	`title` text NOT NULL,
	`updated` integer NOT NULL,
	`phase` text NOT NULL,
	`target` text,
	CONSTRAINT "repair_target" CHECK(("phase" IN ('creating', 'failed') AND "target" IS NULL) OR ("phase" IN ('created', 'ready') AND "target" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX `repair_history` ON `repair_receipts` (`project`,`root`,`updated`);--> statement-breakpoint
CREATE UNIQUE INDEX `repair_active_branch` ON `repair_receipts` (`project`,`root`,`branch`) WHERE "repair_receipts"."phase" <> 'failed';