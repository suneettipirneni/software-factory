CREATE TABLE `delivery_receipts` (
	`attempt` text PRIMARY KEY,
	`source` text NOT NULL,
	`goal` text NOT NULL,
	`revision` text NOT NULL,
	`head` text NOT NULL,
	`branch` text NOT NULL,
	`expected` text NOT NULL,
	`count` integer NOT NULL,
	`updated` integer NOT NULL,
	`phase` text NOT NULL,
	`target` text,
	CONSTRAINT "delivery_target" CHECK(("phase" IN ('creating', 'failed') AND "target" IS NULL) OR ("phase" IN ('created', 'staged', 'incomplete') AND "target" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX `delivery_history` ON `delivery_receipts` (`source`,`goal`,`updated`,`attempt`);