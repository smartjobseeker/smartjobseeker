import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	MCP_PATH,
	metadataResponse,
	protectedResourceMetadata
} from '#lib/server/mcp/oauth/metadata.ts';

/**
 * RFC 9728: where the MCP server says who signs people in. Clients look under
 * the server's own path first and at the bare address after that.
 */
export const GET: RequestHandler = async ({ params, url }) => {
	if (params.path && `/${params.path}` !== MCP_PATH) error(404, 'Not found');
	return metadataResponse(protectedResourceMetadata(url));
};
