/**
 * URLs for the images on profile rows.
 *
 * A slot points at a media library rendition (`logo_id` and the rest), served
 * at `/assets/<id>`.
 *
 * Entity images were once `files` rows served by id from `/assets/<uuid>`,
 * then bytes under `uploads/` named by a `*_path` column; this is the third
 * home, and the first that keeps the original. Readers fell back to the
 * `*_path` file until `scripts/migrate-media-library.ts` had converted a
 * database, and the columns went in migration 0091.
 */
import { renditionUrl } from '#lib/media-library.ts';

export function getEntityMediaUrl(renditionId: string | null | undefined): string | null {
	return renditionUrl(renditionId);
}

/**
 * Get work experience logo URL
 */
export function getWorkExperienceLogoUrl(workExp: { logo_id?: string | null }): string | null {
	return getEntityMediaUrl(workExp.logo_id);
}

/**
 * Get work experience banner URL
 */
export function getWorkExperienceBannerUrl(workExp: { banner_id?: string | null }): string | null {
	return getEntityMediaUrl(workExp.banner_id);
}

/**
 * Get education logo URL
 */
export function getEducationLogoUrl(edu: { logo_id?: string | null }): string | null {
	return getEntityMediaUrl(edu.logo_id);
}

/**
 * Get education banner URL
 */
export function getEducationBannerUrl(edu: { banner_id?: string | null }): string | null {
	return getEntityMediaUrl(edu.banner_id);
}

/**
 * Get side project logo URL
 */
export function getSideProjectLogoUrl(project: { logo_id?: string | null }): string | null {
	return getEntityMediaUrl(project.logo_id);
}

/**
 * A project's cover: the first of its screenshots, from a row loaded with its
 * `project_images` in order. A side project's or a role's project.
 */
export function getProjectCoverUrl(project: {
	project_images?: { rendition_id: string }[] | null;
}): string | null {
	return getEntityMediaUrl(project.project_images?.[0]?.rendition_id);
}
