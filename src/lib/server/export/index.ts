/**
 * Export/Import Module
 *
 * Supports two scopes:
 * - "profile": Resume/CV/portfolio data only
 * - "full": Complete account data including job tracking
 *
 * And two formats:
 * - ZIP: data.json + media files + uploaded document text (the complete export)
 * - JSON: data.json only, for inspecting or piping the structured data
 */

// Types
export type {
	ExportScope,
	ExportFormat,
	ExportOptions,
	ExportContentOptions,
	MediaFile,
	DocumentAttachment,
	DocumentFilePayload,
	ExportedDocument,
	ExportedDocumentFile,
	ExportedTranslation,
	TranslationTarget,
	ExportedResumeTemplate,
	ExportedTemplateAsset,
	TemplateAssetPayload,
	ExportEnvelope,
	ExportedProfileData,
	ProfileExportData,
	FullExportData,
	ExportData
} from './types';

// Export functions
export { buildProfileExport, getProfileName } from './export-profile';
export { buildFullExport } from './export-full';
export {
	createExportZip,
	ImportArchiveTooLargeError,
	MAX_IMPORT_DATA_BYTES,
	parseExportZip
} from './export-zip';

// Import functions
export { importExportData, validateExportData, isLegacyFormat } from './import-data';
export { importMediaFiles } from './import-media';
export { deleteProfileDocuments } from './import-documents';
export { deleteProfileTranslations } from './import-translations';
export { deleteProfilePresentationTemplates } from './import-templates';

// Settings export/import (search_tasks, match_config, email digest, salary)
export {
	buildSettingsExport,
	buildArchiveSettings,
	defaultSettingsExportOptions,
	type SettingsExportOptions
} from './settings-export';
export {
	importSettings,
	SettingsImportRefused,
	importArchiveSettings,
	validateSettingsExport,
	type SettingsImportOptions,
	type SettingsImportSummary
} from './settings-import';
export type {
	SettingsExportData,
	ExportedSearchTask,
	ExportedMatchConfig,
	ExportedEmailDigest,
	ExportedSalary
} from './settings-types';
