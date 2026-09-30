ALTER TABLE `generated_items` ADD `role_id` text;--> statement-breakpoint
ALTER TABLE `generated_items` ADD `topic` text;--> statement-breakpoint
CREATE INDEX `generated_user_role_idx` ON `generated_items` (`user_id`,`role_id`,`kind`,`status`);--> statement-breakpoint
ALTER TABLE `interview_items` ADD `assist` text;--> statement-breakpoint
ALTER TABLE `interviews` ADD `role_id` text;--> statement-breakpoint
ALTER TABLE `interviews` ADD `settings` text;--> statement-breakpoint
ALTER TABLE `profiles` ADD `role_id` text;