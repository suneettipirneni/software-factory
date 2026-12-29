CREATE TABLE `repair_pending` (
	`id` text PRIMARY KEY,
	`payload` text NOT NULL,
	CONSTRAINT `fk_repair_pending_id_repair_receipts_id_fk` FOREIGN KEY (`id`) REFERENCES `repair_receipts`(`id`)
);
