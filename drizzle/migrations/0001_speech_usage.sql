CREATE TABLE IF NOT EXISTS `speech_usage` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`month_key` text NOT NULL,
	`day_key` text NOT NULL,
	`client_key` text NOT NULL,
	`seconds_used` real NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `speech_usage_month_key_idx` ON `speech_usage` (`month_key`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `speech_usage_day_client_idx` ON `speech_usage` (`day_key`,`client_key`);