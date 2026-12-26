import type { RequestHandler } from './$types';
import { authorizationServerMetadata, metadataResponse } from '#lib/server/mcp/oauth/metadata.ts';

/** RFC 8414: the endpoints an app signs in through, and what they support. */
export const GET: RequestHandler = async ({ url }) =>
	metadataResponse(authorizationServerMetadata(url));
