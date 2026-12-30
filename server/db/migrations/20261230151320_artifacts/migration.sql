CREATE TABLE `artifacts` (
	`id` text PRIMARY KEY,
	`job` text NOT NULL,
	`call` text NOT NULL,
	`name` text NOT NULL,
	`caption` text NOT NULL,
	`bytes` integer NOT NULL,
	`created` integer NOT NULL,
	`data` blob NOT NULL,
	CONSTRAINT `fk_artifacts_job_jobs_id_fk` FOREIGN KEY (`job`) REFERENCES `jobs`(`id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `artifact_call` ON `artifacts` (`job`,`call`);