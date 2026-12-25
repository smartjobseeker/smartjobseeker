/**
 * Relations of jobs, matches and the runs that import them.
 */
import { relations } from 'drizzle-orm/relations';
import {
	ai_chats,
	api_keys,
	applications,
	credential_shares,
	device_shares,
	files,
	inbound_emails,
	job_importers,
	job_match_history,
	job_matches,
	job_platforms,
	job_resources,
	job_statuses,
	jobs,
	match_config,
	platform_credentials,
	platform_profiles,
	profiles,
	scraper_agent_iterations,
	scraper_agent_sessions,
	scraper_logs,
	search_task_run_items,
	search_task_runs,
	search_tasks,
	search_tasks_job_sites,
	users,
	verification_email_addresses
} from '../schema';

export const match_configRelations = relations(match_config, ({ one }) => ({
	profile: one(profiles, {
		fields: [match_config.profile_id],
		references: [profiles.id]
	})
}));

export const job_matchesRelations = relations(job_matches, ({ one }) => ({
	ai_chat: one(ai_chats, {
		fields: [job_matches.ai_chat_scoring],
		references: [ai_chats.id]
	}),
	job: one(jobs, {
		fields: [job_matches.job_id],
		references: [jobs.id]
	}),
	profile: one(profiles, {
		fields: [job_matches.profile_id],
		references: [profiles.id]
	})
}));

export const jobsRelations = relations(jobs, ({ one, many }) => ({
	job_matches: many(job_matches),
	job_resources: many(job_resources),
	search_task_run_items: many(search_task_run_items),
	ai_chat: one(ai_chats, {
		fields: [jobs.ai_chat_extraction],
		references: [ai_chats.id]
	}),
	job_platform: one(job_platforms, {
		fields: [jobs.job_platform_id],
		references: [job_platforms.id]
	}),
	applications: many(applications),
	job_statuses: many(job_statuses),
	job_match_histories: many(job_match_history),
	job_importers: many(job_importers)
}));

export const job_resourcesRelations = relations(job_resources, ({ one }) => ({
	file: one(files, {
		fields: [job_resources.file_id],
		references: [files.id]
	}),
	job: one(jobs, {
		fields: [job_resources.job_id],
		references: [jobs.id]
	})
}));

export const search_task_runsRelations = relations(search_task_runs, ({ one, many }) => ({
	search_task: one(search_tasks, {
		fields: [search_task_runs.search_task_id],
		references: [search_tasks.id]
	}),
	search_task_run_items: many(search_task_run_items),
	scraper_logs: many(scraper_logs),
	scraper_agent_iterations: many(scraper_agent_iterations),
	inbound_emails: many(inbound_emails)
}));

export const search_tasksRelations = relations(search_tasks, ({ one, many }) => ({
	search_task_runs: many(search_task_runs),
	profile: one(profiles, {
		fields: [search_tasks.profile_id],
		references: [profiles.id]
	}),
	job_platform: one(job_platforms, {
		fields: [search_tasks.platform_id],
		references: [job_platforms.id]
	}),
	platform_profile: one(platform_profiles, {
		fields: [search_tasks.platform_profile_id],
		references: [platform_profiles.id]
	}),
	api_key: one(api_keys, {
		fields: [search_tasks.sjsbrowser_api_key],
		references: [api_keys.id]
	}),
	search_tasks_job_sites: many(search_tasks_job_sites),
	scraper_agent_sessions: many(scraper_agent_sessions)
}));

export const platform_profilesRelations = relations(platform_profiles, ({ one, many }) => ({
	job_platform: one(job_platforms, {
		fields: [platform_profiles.platform_id],
		references: [job_platforms.id]
	}),
	profile: one(profiles, {
		fields: [platform_profiles.profile_id],
		references: [profiles.id]
	}),
	platform_credential: one(platform_credentials, {
		fields: [platform_profiles.platform_credential_id],
		references: [platform_credentials.id]
	}),
	search_tasks: many(search_tasks)
}));

export const platform_credentialsRelations = relations(platform_credentials, ({ one, many }) => ({
	user: one(users, {
		fields: [platform_credentials.user_id],
		references: [users.id]
	}),
	job_platform: one(job_platforms, {
		fields: [platform_credentials.platform_id],
		references: [job_platforms.id]
	}),
	platform_profiles: many(platform_profiles),
	credential_shares: many(credential_shares)
}));

export const credential_sharesRelations = relations(credential_shares, ({ one }) => ({
	user: one(users, {
		fields: [credential_shares.shared_with],
		references: [users.id]
	}),
	platform_credential: one(platform_credentials, {
		fields: [credential_shares.platform_credential_id],
		references: [platform_credentials.id]
	})
}));

export const job_platformsRelations = relations(job_platforms, ({ many }) => ({
	platform_profiles: many(platform_profiles),
	jobs: many(jobs),
	search_tasks: many(search_tasks)
}));

export const search_task_run_itemsRelations = relations(search_task_run_items, ({ one }) => ({
	job: one(jobs, {
		fields: [search_task_run_items.job_id],
		references: [jobs.id]
	}),
	search_task_run: one(search_task_runs, {
		fields: [search_task_run_items.run_id],
		references: [search_task_runs.id]
	})
}));

export const scraper_logsRelations = relations(scraper_logs, ({ one }) => ({
	search_task_run: one(search_task_runs, {
		fields: [scraper_logs.run_id],
		references: [search_task_runs.id]
	})
}));

export const search_tasks_job_sitesRelations = relations(search_tasks_job_sites, ({ one }) => ({
	search_task: one(search_tasks, {
		fields: [search_tasks_job_sites.search_tasks_id],
		references: [search_tasks.id]
	})
}));

export const scraper_agent_iterationsRelations = relations(scraper_agent_iterations, ({ one }) => ({
	scraper_agent_session: one(scraper_agent_sessions, {
		fields: [scraper_agent_iterations.session_id],
		references: [scraper_agent_sessions.id]
	}),
	search_task_run: one(search_task_runs, {
		fields: [scraper_agent_iterations.run_id],
		references: [search_task_runs.id]
	})
}));

export const scraper_agent_sessionsRelations = relations(
	scraper_agent_sessions,
	({ one, many }) => ({
		scraper_agent_iterations: many(scraper_agent_iterations),
		search_task: one(search_tasks, {
			fields: [scraper_agent_sessions.search_task_id],
			references: [search_tasks.id]
		})
	})
);

export const job_match_historyRelations = relations(job_match_history, ({ one }) => ({
	job: one(jobs, {
		fields: [job_match_history.job_id],
		references: [jobs.id]
	}),
	profile: one(profiles, {
		fields: [job_match_history.profile_id],
		references: [profiles.id]
	})
}));

export const job_importersRelations = relations(job_importers, ({ one }) => ({
	job: one(jobs, {
		fields: [job_importers.job_id],
		references: [jobs.id]
	}),
	profile: one(profiles, {
		fields: [job_importers.profile_id],
		references: [profiles.id]
	})
}));

export const verification_email_addressesRelations = relations(
	verification_email_addresses,
	({ one, many }) => ({
		profile: one(profiles, {
			fields: [verification_email_addresses.profile_id],
			references: [profiles.id]
		}),
		inbound_emails: many(inbound_emails)
	})
);

export const device_sharesRelations = relations(device_shares, ({ one }) => ({
	user: one(users, {
		fields: [device_shares.shared_with],
		references: [users.id]
	}),
	api_key: one(api_keys, {
		fields: [device_shares.api_key_id],
		references: [api_keys.id]
	})
}));
