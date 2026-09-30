CREATE TABLE `auth_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`expires_at` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `code_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`interview_id` text NOT NULL,
	`item_id` text NOT NULL,
	`kind` text NOT NULL,
	`language` text NOT NULL,
	`code` text NOT NULL,
	`result` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`interview_id`) REFERENCES `interviews`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `runs_item_idx` ON `code_runs` (`item_id`);--> statement-breakpoint
CREATE TABLE `interview_items` (
	`id` text PRIMARY KEY NOT NULL,
	`interview_id` text NOT NULL,
	`seq` integer NOT NULL,
	`bank_id` text NOT NULL,
	`kind` text NOT NULL,
	`difficulty` integer NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`instance` text NOT NULL,
	`content` text NOT NULL,
	`personalization` text,
	`draft` text,
	`response` text,
	`evaluation` text,
	`score` real,
	`started_at` text NOT NULL,
	`submitted_at` text,
	FOREIGN KEY (`interview_id`) REFERENCES `interviews`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `items_interview_idx` ON `interview_items` (`interview_id`);--> statement-breakpoint
CREATE TABLE `interviews` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`mode` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`target_role` text NOT NULL,
	`duration_min` integer NOT NULL,
	`language` text DEFAULT 'python' NOT NULL,
	`plan` text NOT NULL,
	`theta` real DEFAULT 0 NOT NULL,
	`theta_history` text DEFAULT '[]' NOT NULL,
	`engine_state` text DEFAULT '{}' NOT NULL,
	`started_at` text NOT NULL,
	`ended_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `interviews_user_idx` ON `interviews` (`user_id`);--> statement-breakpoint
CREATE TABLE `proctor_events` (
	`id` text PRIMARY KEY NOT NULL,
	`interview_id` text NOT NULL,
	`item_id` text,
	`type` text NOT NULL,
	`detail` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`interview_id`) REFERENCES `interviews`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `proctor_interview_idx` ON `proctor_events` (`interview_id`);--> statement-breakpoint
CREATE TABLE `profiles` (
	`user_id` text PRIMARY KEY NOT NULL,
	`target_role` text DEFAULT 'Software Engineer' NOT NULL,
	`experience_level` text DEFAULT 'new_grad' NOT NULL,
	`preferred_language` text DEFAULT 'python' NOT NULL,
	`resume_file_name` text,
	`resume_text` text,
	`resume` text,
	`focus_areas` text DEFAULT '[]' NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `reports` (
	`interview_id` text PRIMARY KEY NOT NULL,
	`data` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`interview_id`) REFERENCES `interviews`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `transcript_turns` (
	`id` text PRIMARY KEY NOT NULL,
	`interview_id` text NOT NULL,
	`item_id` text,
	`role` text NOT NULL,
	`text` text NOT NULL,
	`trigger` text,
	`voice` text,
	`analysis` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`interview_id`) REFERENCES `interviews`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `turns_interview_idx` ON `transcript_turns` (`interview_id`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`name` text NOT NULL,
	`password_hash` text NOT NULL,
	`onboarded` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);