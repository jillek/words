CREATE TABLE `audio_assets` (
	`id` text PRIMARY KEY NOT NULL,
	`lexeme_id` text NOT NULL,
	`clip_type` text NOT NULL,
	`r2_key` text NOT NULL,
	`version_hash` text NOT NULL,
	`tts_provider` text NOT NULL,
	`pitch_contour_json` text,
	`created_at` integer DEFAULT (strftime('%s', 'now') * 1000) NOT NULL,
	FOREIGN KEY (`lexeme_id`) REFERENCES `lexemes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `audio_assets_lexeme_id_idx` ON `audio_assets` (`lexeme_id`);--> statement-breakpoint
CREATE TABLE `concepts` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`category` text NOT NULL,
	`icon_r2_key` text,
	`created_at` integer DEFAULT (strftime('%s', 'now') * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `concepts_slug_unique` ON `concepts` (`slug`);--> statement-breakpoint
CREATE TABLE `lexemes` (
	`id` text PRIMARY KEY NOT NULL,
	`concept_id` text NOT NULL,
	`lang_code` text NOT NULL,
	`script_text` text NOT NULL,
	`romanization` text,
	`tone_pattern` text,
	`example_sentence` text,
	`example_romanization` text,
	`created_at` integer DEFAULT (strftime('%s', 'now') * 1000) NOT NULL,
	FOREIGN KEY (`concept_id`) REFERENCES `concepts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `lexemes_concept_id_idx` ON `lexemes` (`concept_id`);--> statement-breakpoint
CREATE INDEX `lexemes_lang_code_idx` ON `lexemes` (`lang_code`);--> statement-breakpoint
CREATE TABLE `pronunciation_attempts` (
	`id` text PRIMARY KEY NOT NULL,
	`profile_id` text NOT NULL,
	`lexeme_id` text NOT NULL,
	`score` real NOT NULL,
	`created_at` integer DEFAULT (strftime('%s', 'now') * 1000) NOT NULL,
	FOREIGN KEY (`profile_id`) REFERENCES `user_profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`lexeme_id`) REFERENCES `lexemes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `pronunciation_attempts_profile_id_idx` ON `pronunciation_attempts` (`profile_id`);--> statement-breakpoint
CREATE INDEX `pronunciation_attempts_lexeme_id_idx` ON `pronunciation_attempts` (`lexeme_id`);--> statement-breakpoint
CREATE TABLE `track_items` (
	`id` text PRIMARY KEY NOT NULL,
	`track_id` text NOT NULL,
	`concept_id` text NOT NULL,
	`position` integer NOT NULL,
	FOREIGN KEY (`track_id`) REFERENCES `tracks`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`concept_id`) REFERENCES `concepts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `track_items_track_id_idx` ON `track_items` (`track_id`);--> statement-breakpoint
CREATE INDEX `track_items_concept_id_idx` ON `track_items` (`concept_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `track_items_track_position_unique` ON `track_items` (`track_id`,`position`);--> statement-breakpoint
CREATE TABLE `tracks` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`title` text NOT NULL,
	`target_lang_code` text NOT NULL,
	`translation_lang_code` text NOT NULL,
	`audience` text NOT NULL,
	`is_free_tier` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (strftime('%s', 'now') * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tracks_slug_unique` ON `tracks` (`slug`);--> statement-breakpoint
CREATE INDEX `tracks_is_free_tier_idx` ON `tracks` (`is_free_tier`);--> statement-breakpoint
CREATE TABLE `user_profiles` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`display_name` text NOT NULL,
	`visual_mode` text DEFAULT 'standard' NOT NULL,
	`created_at` integer DEFAULT (strftime('%s', 'now') * 1000) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `user_progress` (
	`id` text PRIMARY KEY NOT NULL,
	`profile_id` text NOT NULL,
	`lexeme_id` text NOT NULL,
	`interval_days` real DEFAULT 0 NOT NULL,
	`ease_factor` real DEFAULT 2.5 NOT NULL,
	`repetitions` integer DEFAULT 0 NOT NULL,
	`due_at` integer,
	`last_reviewed_at` integer,
	`last_pronunciation_score` real,
	`created_at` integer DEFAULT (strftime('%s', 'now') * 1000) NOT NULL,
	`updated_at` integer DEFAULT (strftime('%s', 'now') * 1000) NOT NULL,
	FOREIGN KEY (`profile_id`) REFERENCES `user_profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`lexeme_id`) REFERENCES `lexemes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `user_progress_profile_id_idx` ON `user_progress` (`profile_id`);--> statement-breakpoint
CREATE INDEX `user_progress_lexeme_id_idx` ON `user_progress` (`lexeme_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `user_progress_profile_lexeme_unique` ON `user_progress` (`profile_id`,`lexeme_id`);