CREATE TABLE `sessions` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`expires_at` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `sessions_user_id_idx` ON `sessions` (`user_id`);--> statement-breakpoint
CREATE INDEX `sessions_expires_at_idx` ON `sessions` (`expires_at`);--> statement-breakpoint
CREATE TABLE `user_card_progress` (
	`user_id` text NOT NULL,
	`track_id` text NOT NULL,
	`card_id` text NOT NULL,
	`best_score` real DEFAULT 0,
	`attempts` integer DEFAULT 0,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP,
	PRIMARY KEY(`user_id`, `track_id`, `card_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `user_card_progress_track_id_idx` ON `user_card_progress` (`track_id`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text,
	`display_name` text,
	`provider` text NOT NULL,
	`provider_sub` text NOT NULL,
	`plan` text DEFAULT 'free' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT "users_provider_check" CHECK("users"."provider" IN ('apple', 'google')),
	CONSTRAINT "users_plan_check" CHECK("users"."plan" IN ('free', 'pro'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_provider_sub_unique` ON `users` (`provider`,`provider_sub`);