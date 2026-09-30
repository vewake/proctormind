CREATE TABLE `code_snapshots` (
	`id` text PRIMARY KEY NOT NULL,
	`interview_id` text NOT NULL,
	`item_id` text NOT NULL,
	`language` text NOT NULL,
	`code` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`interview_id`) REFERENCES `interviews`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `snapshots_item_idx` ON `code_snapshots` (`interview_id`,`item_id`);--> statement-breakpoint
CREATE TABLE `drill_attempts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`ref` text,
	`prompt` text NOT NULL,
	`transcript` text NOT NULL,
	`duration_sec` real NOT NULL,
	`voice` text,
	`feedback` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `drills_user_idx` ON `drill_attempts` (`user_id`,`kind`);--> statement-breakpoint
CREATE TABLE `resume_reviews` (
	`user_id` text PRIMARY KEY NOT NULL,
	`resume_hash` text NOT NULL,
	`data` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `share_links` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`interview_id` text NOT NULL,
	`options` text NOT NULL,
	`views` integer DEFAULT 0 NOT NULL,
	`expires_at` text,
	`revoked_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`interview_id`) REFERENCES `interviews`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `share_interview_idx` ON `share_links` (`interview_id`);--> statement-breakpoint
CREATE INDEX `share_user_idx` ON `share_links` (`user_id`);