/**
 * HTML module - re-exports all HTML processing functionality
 */

// The posting's own address
export { extractSourceUrlFromMeta } from './extract.js';

// HTML stripping for LLM
export { stripHtmlForLlm, type StripHtmlOptions } from './strip.js';
