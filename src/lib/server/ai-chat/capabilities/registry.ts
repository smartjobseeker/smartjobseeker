import { PROFILE_CAPABILITIES } from '../profile-capabilities';
import { TEXT_CAPABILITIES } from '../text-version-capabilities';
import { TEXT_CREATE_CAPABILITIES } from '../text-create-capabilities';
import { MATCH_CONFIG_CAPABILITIES } from '../match-config-capability';
import { BASIC_INFO_CAPABILITIES } from '../basic-info-capability';
import { DIRECTIVE_CAPABILITIES } from '../directive-capability';
import { TEXT_COMMIT_CAPABILITIES } from '../text-commit-capabilities';
import { REORDER_CAPABILITIES } from '../reorder-capabilities';
import { DELETE_CAPABILITIES } from '../delete-capabilities';
import { TAG_CAPABILITIES } from '../tag-capabilities';
import { VERSION_CAPABILITIES } from '../version-capabilities';
import { PROJECT_IMAGE_CAPABILITIES } from '../project-image-capabilities';
import { RELATED_LINK_CAPABILITIES } from '../related-link-capabilities';
import { PEOPLE_CAPABILITIES } from '../people-capabilities';
import { IMPORT_TASK_CAPABILITIES } from '../import-task-capabilities';
import { addJobs } from '../add-jobs-capability';
import type { Capability, CapabilityDef } from './types';
import { editJobDetails, editJobDescription, editJobSkills } from './jobs';
import { editApplicationDetails, addApplication } from './applications';
import { updateApplicationStatus } from './application-status';
import { addActivityRecord } from './activity';

/**
 * The capability registry — the one place a write is taught to the assistant.
 * Add an entry here and every route scope that lists it can propose that edit.
 */
export const CAPABILITIES: Record<Capability, CapabilityDef> = {
	edit_job_details: editJobDetails,
	edit_job_description: editJobDescription,
	edit_job_skills: editJobSkills,
	edit_application_details: editApplicationDetails,
	update_application_status: updateApplicationStatus,
	add_activity_record: addActivityRecord,
	add_application: addApplication,
	add_jobs: addJobs,
	...PROFILE_CAPABILITIES,
	...TEXT_CAPABILITIES,
	...TEXT_CREATE_CAPABILITIES,
	...TEXT_COMMIT_CAPABILITIES,
	...MATCH_CONFIG_CAPABILITIES,
	...BASIC_INFO_CAPABILITIES,
	...DIRECTIVE_CAPABILITIES,
	...REORDER_CAPABILITIES,
	...DELETE_CAPABILITIES,
	...TAG_CAPABILITIES,
	...VERSION_CAPABILITIES,
	...PROJECT_IMAGE_CAPABILITIES,
	...RELATED_LINK_CAPABILITIES,
	...PEOPLE_CAPABILITIES,
	...IMPORT_TASK_CAPABILITIES
};
