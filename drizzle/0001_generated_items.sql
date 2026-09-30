CREATE TABLE `generated_items` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`difficulty` integer NOT NULL,
	`tags` text DEFAULT '[]' NOT NULL,
	`category` text,
	`title` text NOT NULL,
	`data` text NOT NULL,
	`status` text DEFAULT 'ready' NOT NULL,
	`used_in_interview_id` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `generated_user_idx` ON `generated_items` (`user_id`,`kind`,`status`);