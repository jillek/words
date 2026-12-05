CREATE TABLE `ai_teacher_usage` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`day_key` text NOT NULL,
	`client_key` text NOT NULL,
	`kind` text NOT NULL,
	`neuron_units` integer DEFAULT 0 NOT NULL,
	`azure_check` integer DEFAULT false NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP
);
--> statement-breakpoint
CREATE INDEX `ai_teacher_usage_day_client_idx` ON `ai_teacher_usage` (`day_key`,`client_key`,`kind`);--> statement-breakpoint
CREATE INDEX `ai_teacher_usage_day_idx` ON `ai_teacher_usage` (`day_key`);--> statement-breakpoint
CREATE TABLE `conversation_turns` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`conversation_id` text NOT NULL,
	`role` text NOT NULL,
	`spoken_text` text NOT NULL,
	`phonetic` text,
	`translation` text,
	`coaching_tip` text,
	`native_suggestion` text,
	`pronunciation_score` real,
	`pronunciation_details` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP,
	FOREIGN KEY (`conversation_id`) REFERENCES `conversations`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "conversation_turns_role_check" CHECK("conversation_turns"."role" IN ('teacher', 'user'))
);
--> statement-breakpoint
CREATE INDEX `conversation_turns_conversation_id_idx` ON `conversation_turns` (`conversation_id`);--> statement-breakpoint
CREATE TABLE `conversations` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`locale` text NOT NULL,
	`scenario_id` text NOT NULL,
	`title` text NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `conversations_user_id_idx` ON `conversations` (`user_id`);--> statement-breakpoint
CREATE TABLE `teacher_saved_phrases` (
	`user_id` text NOT NULL,
	`turn_id` integer NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP,
	PRIMARY KEY(`user_id`, `turn_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`turn_id`) REFERENCES `conversation_turns`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `teacher_saved_phrases_turn_id_idx` ON `teacher_saved_phrases` (`turn_id`);