/**
 * Centralized Configuration
 * All environment variables and configuration in one place
 * with validation
 */

import { getEnv } from '#lib/tools/get-env.ts';

export interface AppConfig {
	// Environment
	nodeEnv: string;
	isDevelopment: boolean;
	isProduction: boolean;

	// Database
	databaseUrl: string;

	// External Services
	publicSiteUrl: string;

	// GitHub (repo-derived project evidence — deterministic metadata fetch).
	// Optional: unauthenticated works but shares a 60 req/hour PER-SERVER budget.
	// Any read-only token lifts that to 5,000/hour. This one is server-wide and
	// only ever reaches public repos.
	githubToken: string;

	// GitHub App — how a USER grants read access to their own private repos.
	//
	// Preferred over asking them for a token: the install screen is GitHub's own
	// per-repo picker, the granted set can be changed later without re-issuing
	// anything, and what we hold is an installation id (an identifier) rather
	// than a bearer credential. The only long-lived secret is the app private
	// key below, which mints 1-hour installation tokens on demand.
	//
	// Unset in every environment until the app is registered; the feature
	// degrades to public-repos-only rather than erroring.
	githubAppId: string;
	/** App slug, for building the install URL (github.com/apps/<slug>). */
	githubAppSlug: string;
	/**
	 * PEM private key, base64-encoded so it survives a single-line env var.
	 *
	 * Canonical copy belongs in `keys/github-app.pem` — same arrangement as the
	 * release-signing keys, which live there and are consumed from env.
	 */
	githubAppPrivateKey: string;
	/**
	 * OAuth client credentials for the SAME app.
	 *
	 * Required, not optional: the install callback has to prove the browser
	 * controls the GitHub account the installation belongs to, and the only way
	 * to do that is a user-to-server token. Without these the callback fails
	 * closed. See the install-hijacking note in the callback route.
	 */
	githubAppClientId: string;
	githubAppClientSecret: string;

	// Browser
	chromePath: string;

	// Internal rendering (for server-side PDF generation)
	internalRenderSecret: string;

	// LLM (for TypeScript/SvelteKit app)
	llmProvider: 'groq' | 'gemini' | 'openai' | 'deepseek' | 'cerebras';
	llmModel: string; // Configurable model name, with smart defaults per provider
	// Model + provider used specifically for résumé/CV auto-translation.
	// Translation is a model-leverage task, so it can point at a stronger model
	// (and a different provider) than the app default.
	llmTranslateModel: string;
	llmTranslateProvider: string;
	// Model + provider for user-facing writing (cover letters, application
	// answers, AI chat). Prose quality matters and volume is low, so this can use
	// a stronger model/provider than the extraction pipeline. Falls back to the
	// app provider/model.
	llmWritingModel: string;
	llmWritingProvider: string;
	// Model + provider for the tailoring review (`tailor_resume_selection`), the
	// call that decides which resume lines a reader of one posting must see. Its
	// own pair because it is a judgement, not writing, and measured best on a
	// model neither of the other two pairs uses. See loadConfig.
	llmTailorProvider: string;
	llmTailorModel: string;
	// How hard a Gemini 3.x model thinks before it answers, for every Gemini
	// call the app makes (writing, translation, the tailoring review). The
	// 2.5 line takes a numeric budget instead; see createLangChainModel.
	geminiThinkingLevel: 'LOW' | 'MEDIUM' | 'HIGH';
	// Second provider/model tried once when a WRITING call fails for a reason a
	// different provider could survive. Empty provider = no failover, which is
	// also what an unusable target (no API key, or the writing pair itself)
	// resolves to. Writing only, on purpose — see ChatCompletionOptions.fallback.
	llmWritingFallbackProvider: string;
	llmWritingFallbackModel: string;
	// The same for extraction and scraping calls, and OFF unless configured —
	// the compatible target is unfunded. See llm/fallback.ts.
	llmFallbackProvider: string;
	llmFallbackModel: string;
	groqApiKey: string;
	geminiApiKey: string;
	openaiApiKey: string;
	deepseekApiKey: string;
	cerebrasApiKey: string;
	// Who decides the matcher's skill pass (`extract_matched_skills`). 'llm' runs
	// the prompt on llmProvider/llmModel; 'typesafe' asks TypeSafe's Jev one
	// yes/no question per skill and falls back to the prompt whenever that fails
	// (ai-chat/skill-decisions.ts). 'typesafe' with no key resolves to 'llm'.
	skillMatchProvider: 'llm' | 'typesafe';
	// Who decides the matcher's score (`score_job_match`). 'llm' runs the prompt,
	// which also writes the match's summary, strengths and gaps; 'typesafe' asks
	// Jev one question per factor the prompt weighs (ai-chat/match-decisions.ts),
	// leaves the text to be written when the job is opened
	// (ai-chat/match-explanation.ts), and falls back to the prompt whenever Jev
	// fails. 'typesafe' with no key resolves to 'llm'.
	matchScoreProvider: 'llm' | 'typesafe';
	typesafeApiKey: string;

	// Embeddings (semantic skill matching / RAG retrieval)
	// Separate from the completion providers: the app provider (groq) has no
	// embeddings API at all, so embeddings get their own provider/model. Reuses
	// the same API keys. Note "chat" here means chat-COMPLETION, not the assistant
	// chat — that follows llmWritingProvider above, and runs on gemini.
	embeddingProvider: 'openai' | 'gemini';
	embeddingModel: string;
	// Native dimensionality the model returns; what we persist in skill_embeddings.
	embeddingDimensions: number;
	// Working dimensionality: vectors are truncated to this on load for in-memory
	// cosine (Matryoshka — see truncateVector). <= embeddingDimensions. This is
	// what the skill threshold is tuned against, so the two move together.
	embeddingWorkingDimensions: number;
	// Master switch — when off (or no key for the provider), semantic features
	// degrade gracefully to the existing exact matching.
	embeddingEnabled: boolean;
	// Cosine threshold above which two skills count as a semantic match.
	// Needs empirical tuning per embedding model (see SEMANTIC-MATCHING plan).
	embeddingSkillThreshold: number;
	// Floor cosine for semantic project↔job RAG retrieval (a different, higher-
	// baseline distribution than the skill threshold — not comparable).
	embeddingProjectThreshold: number;
	// How project retrieval merges its semantic and keyword rankers: 'fused'
	// (reciprocal rank fusion of both full lists, the default) or 'graph_slot'
	// (the keyword ranker gets the last of the K slots, withGraphPick). See
	// planning/PROJECT-RETRIEVAL-FUSION.md.
	projectRetrievalMerge: 'fused' | 'graph_slot';
	// Whether the assistant may write a timeline entry the applicant has just
	// reported, without the card's Apply click. Off unless set: it is on trial on
	// dev. See ai-chat/direct-log.ts and planning/LOG-AS-YOU-GO.md.
	assistantDirectLogs: boolean;
	// Whether the assistant answers as an agent over the MCP tools (one LangGraph
	// graph per turn, ai-chat/agent) rather than with one structured call. Off
	// unless set: on trial on dev first, then preview. With it off the chat is
	// today's call to the byte. See planning/ASSISTANT-AGENT.md.
	assistantAgent: boolean;

	// LLM Configuration
	llmCacheTTL: number; // milliseconds

	/** Instance-wide model spend per UTC day, in USD; 0 turns it off (llm/spend-limit.ts). */
	llmDailyLimitUsd: number;

	// Retry Configuration
	retryMaxAttempts: number;
	retryInitialDelay: number;
	retryMaxDelay: number;

	// Redis
	redisHost: string;
	redisPort: number;

	// Scraping
	/** Whether this install has the worker that imports through a browser. */
	browserImport: boolean;
	browserProvider: string;
	defaultBrowserProvider: string;
	defaultMaxJobs: number | null;
	localBrowserAllowed: boolean;
}

/**
 * Get model for a given provider
 * Priority: Provider-specific env var → Hardcoded default
 */
function getModelForProvider(provider: string): string {
	const hardcodedDefaults: Record<string, string> = {
		groq: 'openai/gpt-oss-120b',
		// What the writing and tailoring routes below already name. The default
		// here was gemini-2.0-flash-exp, which Google retired in June 2026, so a
		// fresh install that set only the provider called a model that is gone.
		gemini: 'gemini-3.8-flash',
		openai: 'gpt-4o',
		deepseek: 'deepseek-chat',
		// llama-3.3-70b until 2026-12-18; Cerebras dropped it in February 2026.
		// gpt-oss-120b is the model the Groq default runs, which is what makes
		// Cerebras the extraction fallback (llm/fallback.ts).
		cerebras: 'gpt-oss-120b'
	};

	// Provider-specific env var names
	const providerEnvVars: Record<string, string> = {
		groq: 'SJS_LLM_MODEL_GROQ',
		gemini: 'SJS_LLM_MODEL_GEMINI',
		openai: 'SJS_LLM_MODEL_OPENAI',
		deepseek: 'SJS_LLM_MODEL_DEEPSEEK',
		cerebras: 'SJS_LLM_MODEL_CEREBRAS'
	};

	const hardcodedDefault = hardcodedDefaults[provider] || hardcodedDefaults.groq;
	const providerEnvVar = providerEnvVars[provider];

	// Priority: provider-specific → hardcoded default
	return providerEnvVar ? getEnv(providerEnvVar, hardcodedDefault) : hardcodedDefault;
}

/**
 * Load and validate configuration
 */
// Default embedding model + dimensions per provider.
const EMBEDDING_DEFAULTS: Record<
	string,
	{ model: string; dimensions: number; workingDimensions: number }
> = {
	// text-embedding-3-small is already compact; work at native.
	openai: {
		model: 'text-embedding-3-small',
		dimensions: 1536,
		workingDimensions: 1536
	},
	// text-embedding-004 / embedding-001 are decommissioned — they return an API
	// error, which embedDocuments() swallows into empty vectors (see
	// llm/embeddings.ts). gemini-embedding-001 is the current model. We persist
	// the native 3072 (@langchain/google-genai@2 doesn't expose
	// outputDimensionality) but truncate to 768 on load: measured over the live
	// vocabulary, 768 preserves signal (k8s≈Kubernetes ~0.80) at ~1/4 the memory
	// and cosine cost. The 0.68 skill threshold is tuned for 768 — retune if this
	// changes.
	gemini: {
		model: 'gemini-embedding-001',
		dimensions: 3072,
		workingDimensions: 768
	}
};

function loadConfig(): AppConfig {
	const nodeEnv = getEnv('NODE_ENV', 'development');
	const llmProvider = getEnv('SJS_LLM_PROVIDER', 'groq');
	const geminiApiKey = getEnv('SJS_LLM_API_KEY_GEMINI', '');
	/**
	 * Translation and user-facing writing can each run on a different provider
	 * than the rest of the app.
	 *
	 * Both default to gemini WHEN A GEMINI KEY IS PRESENT, and to the app
	 * provider otherwise. Two things make that the right default rather than a
	 * preference:
	 *
	 *  - The prompts that follow `llmWritingProvider` include the assistant chat
	 *    (`personal_agent_chat*` — see WRITING_PROMPT_KEYS in ai-chat/utils.ts),
	 *    whose context budget is sized against a 1M-token model. On the app
	 *    default (gpt-oss-120b, 131k) a busy application page runs close to the
	 *    wall: ~250k chars of context blocks plus the exempt profile blob.
	 *  - Falling through to the app provider is silent. Dev and preview both set
	 *    these explicitly, so the fallthrough only ever described an env nobody
	 *    had configured — which is exactly where writing on the extraction model
	 *    would go unnoticed.
	 *
	 * Keyed on the API key because there is NO runtime failover (see
	 * createChatModel): an unconditional gemini default would turn a missing key
	 * from a quiet downgrade into a hard failure on every writing call. Same
	 * lesson as the embedding provider below, where defaulting to a provider
	 * with no quota was the bug.
	 */
	const preferredWritingProvider = geminiApiKey ? 'gemini' : llmProvider;
	const llmTranslateProvider = getEnv('SJS_LLM_TRANSLATE_PROVIDER', '') || preferredWritingProvider;
	const llmWritingProvider = getEnv('SJS_LLM_WRITING_PROVIDER', '') || preferredWritingProvider;
	/**
	 * gemini-3.8-flash since 2026-11-03. gemini-2.5-pro, the writing model
	 * before it, is retired on 2026-12-01 and every request to it is served by
	 * 3.8 Flash from then on, so the pair names the model that answers rather
	 * than riding the redirect: ai_chats and the cost table then record what
	 * ran. Chosen over gemini-3.1-pro-preview on five replayed dev turns
	 * (oss scripts/compare-writing-models.ts, 2026-11-03): Flash read the record
	 * more thoroughly and faster, 3.1 Pro wrote tighter prose but missed on
	 * substance twice, and it is a preview with the preview's lifetime. Same
	 * 1M-token context as 2.5 Pro, so the assistant's budget is unchanged.
	 */
	const llmWritingModel =
		getEnv('SJS_LLM_WRITING_MODEL', '') ||
		(llmWritingProvider === 'gemini'
			? 'gemini-3.8-flash'
			: getModelForProvider(llmWritingProvider));
	/**
	 * The tailoring review reads a posting against a shortlist of resume lines
	 * and marks what a reader must see. gpt-oss-120b, the app pair, judged lines
	 * by their subject ("a Telegram tool is niche") where the posting asked for
	 * what the work shows; Gemini 3.8 Flash did not. On the tailoring golden set,
	 * the same prompt kept 98.8% of the musts on it against 91.6% (2026-10-11,
	 * planning/TAILORED-VERSIONS.md D36), at about 30s and $0.02 a review rather
	 * than 5s and $0.002. Keyed on the Gemini key like the writing pair, so a
	 * missing key falls back to the app pair rather than failing every review.
	 */
	const llmTailorProvider = getEnv('SJS_LLM_TAILOR_PROVIDER', '') || preferredWritingProvider;
	const llmTailorModel =
		getEnv('SJS_LLM_TAILOR_MODEL', '') ||
		(llmTailorProvider === 'gemini' ? 'gemini-3.8-flash' : getModelForProvider(llmTailorProvider));

	/**
	 * MEDIUM is the model's own default and what the old numeric budget was
	 * getting on gemini-3.8-flash (probed 2026-11-03: a budget of 4,096 thinks
	 * like MEDIUM, one of 2,048 or less does not think at all). LOW turns
	 * thinking off on 3.8 Flash; HIGH roughly half as much again as MEDIUM, at
	 * the output rate. Accepted in any case; an unknown value is MEDIUM and
	 * says so, because a typo here should not take every writing call down.
	 */
	const thinkingLevelWanted = getEnv('SJS_LLM_GEMINI_THINKING_LEVEL', 'medium').toUpperCase();
	const geminiThinkingLevel: AppConfig['geminiThinkingLevel'] =
		thinkingLevelWanted === 'LOW' ||
		thinkingLevelWanted === 'MEDIUM' ||
		thinkingLevelWanted === 'HIGH'
			? thinkingLevelWanted
			: 'MEDIUM';
	if (geminiThinkingLevel !== thinkingLevelWanted) {
		console.warn(
			`SJS_LLM_GEMINI_THINKING_LEVEL=${thinkingLevelWanted} is not low, medium or high; using medium`
		);
	}

	const PROVIDER_KEY_ENV: Record<string, string> = {
		groq: 'SJS_LLM_API_KEY_GROQ',
		gemini: 'SJS_LLM_API_KEY_GEMINI',
		openai: 'SJS_LLM_API_KEY_OPENAI',
		deepseek: 'SJS_LLM_API_KEY_DEEPSEEK',
		cerebras: 'SJS_LLM_API_KEY_CEREBRAS'
	};
	const hasApiKeyFor = (provider: string): boolean => {
		const envVar = PROVIDER_KEY_ENV[provider];
		return !!envVar && !!getEnv(envVar, '');
	};

	/**
	 * Runtime failover, for user-facing WRITING and nothing else.
	 *
	 * Why only writing: a person is waiting on the answer, reads it, and can
	 * regenerate it, so a different model's prose is an acceptable substitute.
	 * Nothing else in the app has that property. Matcher scores from two models
	 * are not comparable and the jobs list filters on score; embeddings from two
	 * providers are not even in the same vector space. Those degrade correctly
	 * already (the matcher's provider-unavailable pause, isEmbeddingConfigured).
	 *
	 * Why the app provider is the default target: preview and production set no
	 * SJS_LLM_WRITING_PROVIDER at all, so they already write on it. The fallback
	 * is therefore a model this project ships writing on rather than an untried
	 * one that first runs during an incident — which matters because llm:smoke
	 * and the golden sets only ever validate the CONFIGURED pair.
	 *
	 * gpt-oss-120b is the shallower writer of the two and a 131k window against
	 * gemini-3.8-flash's 1M, so the app provider is the available answer rather
	 * than the good one. `SJS_LLM_WRITING_FALLBACK_PROVIDER=openai` is the
	 * one-variable upgrade, and it is deliberately NOT the default: probed
	 * 2026-09-19, that account has no credits, and a default pointing at it
	 * would replace a fallback that works with one that cannot.
	 *
	 * Disabled (empty provider) when the target has no API key, or resolves to
	 * the writing pair itself. Same lesson as preferredWritingProvider above and
	 * the embedding provider below: a default pointing at a provider with no
	 * quota turns a quiet degrade into a hard failure. `none` disables it
	 * explicitly. Read with `||` rather than `??`, so `${VAR:-}` from Compose is
	 * safe.
	 */
	const writingFallbackChoice =
		getEnv('SJS_LLM_WRITING_FALLBACK_PROVIDER', '') ||
		(llmWritingProvider === llmProvider ? 'none' : llmProvider);
	const writingFallbackWanted = writingFallbackChoice === 'none' ? '' : writingFallbackChoice;
	const llmWritingFallbackProvider = hasApiKeyFor(writingFallbackWanted)
		? writingFallbackWanted
		: '';
	const llmWritingFallbackModel = llmWritingFallbackProvider
		? getEnv('SJS_LLM_WRITING_FALLBACK_MODEL', '') ||
			getModelForProvider(llmWritingFallbackProvider)
		: '';

	/**
	 * Extraction / scraping failover. OFF unless `SJS_LLM_FALLBACK_PROVIDER`
	 * names a target, which is the opposite of the writing default above, for
	 * two independent reasons.
	 *
	 * **Structural:** only `groq` and `cerebras` take the JSON-mode path in
	 * generateWithLangChain. Any other target sends `extract_job_data` through
	 * withStructuredOutput, where its salary `.transform()`s throw. So the set of
	 * providers that can serve extraction today has exactly one member that is
	 * not the app provider itself.
	 *
	 * **Practical:** a key is a string, not a balance. `hasApiKeyFor` cannot
	 * tell a funded account from an empty one, and on 2026-09-19 the Cerebras,
	 * DeepSeek and OpenAI keys this project held were all unfunded or invalid.
	 * A default here would enable a fallback that spends a round trip to reach
	 * the error it started with.
	 *
	 * Set it explicitly once the target is funded: `cerebras`, whose default
	 * model is gpt-oss-120b (see llm/fallback.ts). `SJS_LLM_FALLBACK_MODEL`, or
	 * else `SJS_LLM_MODEL_CEREBRAS`, overrides that. Any other target needs a
	 * PROVIDER_COSTS row first (both copies), or its calls price as null.
	 */
	const extractionFallbackChoice = getEnv('SJS_LLM_FALLBACK_PROVIDER', '');
	const llmFallbackProvider =
		extractionFallbackChoice &&
		extractionFallbackChoice !== 'none' &&
		extractionFallbackChoice !== llmProvider &&
		hasApiKeyFor(extractionFallbackChoice)
			? extractionFallbackChoice
			: '';
	const llmFallbackModel = llmFallbackProvider
		? getEnv('SJS_LLM_FALLBACK_MODEL', '') || getModelForProvider(llmFallbackProvider)
		: '';
	// Default to gemini: it is the provider this project actually pays for
	// (SJS_LLM_WRITING_PROVIDER / SJS_LLM_TRANSLATE_PROVIDER), and Groq — the
	// app default, which has no embeddings API at all. Defaulting to openai meant
	// the default config pointed at a provider with no quota.
	const embeddingProvider: 'openai' | 'gemini' =
		getEnv('SJS_EMBEDDING_PROVIDER', 'gemini') === 'openai' ? 'openai' : 'gemini';
	const embeddingDefaults = EMBEDDING_DEFAULTS[embeddingProvider];

	const config = {
		// Environment
		nodeEnv,
		isDevelopment: nodeEnv === 'development',
		isProduction: nodeEnv === 'production',

		// Database
		databaseUrl: getEnv('SJS_DATABASE_URL'),

		// External Services
		publicSiteUrl: getEnv('SJS_APP_URL_HOST', 'http://localhost:5173'),
		githubToken: getEnv('SJS_GITHUB_TOKEN', ''),
		githubAppId: getEnv('SJS_GITHUB_APP_ID', ''),
		githubAppSlug: getEnv('SJS_GITHUB_APP_SLUG', ''),
		githubAppPrivateKey: getEnv('SJS_GITHUB_APP_PRIVATE_KEY', ''),
		githubAppClientId: getEnv('SJS_GITHUB_APP_CLIENT_ID', ''),
		githubAppClientSecret: getEnv('SJS_GITHUB_APP_CLIENT_SECRET', ''),

		// Browser
		chromePath: getEnv('SJS_CHROME_PATH', ''),

		// Internal rendering (for server-side PDF generation). No default: an
		// unset value fails closed — the hooks bypass that trusts this secret is
		// disabled unless it is set to a real value. The former default
		// ('dev-internal-render-secret') was public in the oss repo and thus a
		// live auth bypass on every environment that never overrode it.
		internalRenderSecret: getEnv('SJS_INTERNAL_RENDER_SECRET', ''),

		// LLM (for TypeScript/SvelteKit app)
		llmProvider: llmProvider as 'groq' | 'gemini' | 'openai' | 'deepseek' | 'cerebras',
		llmModel: getModelForProvider(llmProvider),
		// Translation is a model-leverage task and can point at a stronger model
		// (and provider) than the app default. On Groq, llama-3.3-70b handles
		// CV-style Dutch/German far better than the reasoning gpt-oss default; on
		// Gemini, flash follows keep-English + uniform-past style reliably.
		// Override with SJS_LLM_TRANSLATE_PROVIDER / SJS_LLM_TRANSLATE_MODEL.
		llmTranslateProvider,
		llmTranslateModel:
			getEnv('SJS_LLM_TRANSLATE_MODEL', '') ||
			(llmTranslateProvider === 'groq'
				? 'llama-3.3-70b-versatile'
				: llmTranslateProvider === 'gemini'
					? 'gemini-3.8-flash'
					: getModelForProvider(llmTranslateProvider)),
		llmWritingProvider,
		llmWritingModel,
		llmTailorProvider,
		llmTailorModel,
		geminiThinkingLevel,
		llmWritingFallbackProvider,
		llmWritingFallbackModel,
		llmFallbackProvider,
		llmFallbackModel,
		groqApiKey: getEnv('SJS_LLM_API_KEY_GROQ', ''),
		geminiApiKey,
		openaiApiKey: getEnv('SJS_LLM_API_KEY_OPENAI', ''),
		deepseekApiKey: getEnv('SJS_LLM_API_KEY_DEEPSEEK', ''),
		cerebrasApiKey: getEnv('SJS_LLM_API_KEY_CEREBRAS', ''),
		skillMatchProvider:
			getEnv('SJS_LLM_SKILL_MATCH_PROVIDER', '') === 'typesafe' &&
			getEnv('SJS_LLM_API_KEY_TYPESAFE', '')
				? ('typesafe' as const)
				: ('llm' as const),
		matchScoreProvider:
			getEnv('SJS_LLM_MATCH_SCORE_PROVIDER', '') === 'typesafe' &&
			getEnv('SJS_LLM_API_KEY_TYPESAFE', '')
				? ('typesafe' as const)
				: ('llm' as const),
		typesafeApiKey: getEnv('SJS_LLM_API_KEY_TYPESAFE', ''),

		// Embeddings
		embeddingProvider,
		embeddingModel: getEnv('SJS_EMBEDDING_MODEL', embeddingDefaults.model),
		embeddingDimensions: parseInt(
			getEnv('SJS_EMBEDDING_DIMENSIONS', String(embeddingDefaults.dimensions)),
			10
		),
		embeddingWorkingDimensions: parseInt(
			getEnv('SJS_EMBEDDING_WORKING_DIMENSIONS', String(embeddingDefaults.workingDimensions)),
			10
		),
		embeddingEnabled: getEnv('SJS_EMBEDDING_ENABLED', 'false') === 'true',
		// Tuned 2026-07-20 against gemini-embedding-001 truncated to 768 working
		// dims over the live job-skill vocabulary (9,385 skills). The original 0.55
		// was never measured and sat INSIDE the noise floor: unrelated skills have a
		// median cosine of ~0.51-0.54 (p99 ~0.63), so "Python" matched
		// "communication" and "k8s" matched "CRM knowledge". At 0.55 a profile
		// listing "React" expanded to ~half the vocabulary, making every profile
		// match every job. At 0.68 (768 dims) expansion is ~10-30 terms per skill
		// and stays above the noise ceiling. Guarded by skill-threshold.test.ts
		// against real data — re-tune (and regenerate that fixture) if the model OR
		// the working dimension changes.
		// RE-TUNED 2026-08-26, 0.68 -> 0.74. The 0.68 above was correct for a world
		// where expansion was the ONLY source of recall; the skill ontology
		// (skill-ontology.ts) now supplies it from curated directional edges, so
		// this layer's job changed from "find everything related" to "catch what
		// the ontology has no edge for" — and its optimum moved with it.
		// Swept against the 40 labelled pairs in planning/SKILL-ONTOLOGY.md:
		//   0.68  ontology+embeddings  precision 80.0%  recall 70.6%  F1 75.0%
		//   0.74                       precision 91.7%  recall 64.7%  F1 75.9%
		//   0.80                       precision 90.9%  recall 58.8%  F1 71.4%
		// 0.74 is better on precision AND F1; past it the layer contributes
		// nothing over exact matching and the stack collapses to ontology-only.
		embeddingSkillThreshold: parseFloat(getEnv('SJS_EMBEDDING_SKILL_THRESHOLD', '0.74')),
		// Floor cosine for semantic project↔job retrieval (documents/retrieval.ts).
		// This is job-description-vs-project-text, a DIFFERENT distribution from the
		// skill-vs-skill threshold above — long-text embeddings have a much higher
		// baseline similarity, so this is NOT comparable to 0.68. The corpus is the
		// applicant's OWN handful of projects and we only take top-K, so the floor's
		// job is to drop projects that fit nothing (applying outside your field),
		// not to prune a large candidate set.
		//
		// 0.50 measured 2026-07-26 against gemini-embedding-001 (768 working dims),
		// One profile's real projects: an AI role scored the AI-assessments project 0.66
		// and AI-adjacent side projects 0.53-0.58, while an unrelated gardening role
		// topped out at 0.49 across every software project. 0.50 cleanly admits the
		// former and rejects the latter. N=1 profile — a knob, not a tuned constant;
		// re-measure if it hides relevant projects or lets off-field ones through.
		// See planning/SEMANTIC-MATCHING-AND-RAG.md.
		embeddingProjectThreshold: parseFloat(getEnv('SJS_EMBEDDING_PROJECT_THRESHOLD', '0.50')),
		// Fusion is the default since the labelled project-retrieval set (one
		// profile, 21 cases, 2026-09-25) put it ahead of the graph slot on every
		// measure: 67% of the projects labelled best reached the top three against
		// 56%, with more good picks and fewer wrong ones. The switch stays so that
		// going back is an env change. Anything but 'graph_slot' is fused.
		projectRetrievalMerge: (getEnv('SJS_PROJECT_RETRIEVAL_MERGE', 'fused') === 'graph_slot'
			? 'graph_slot'
			: 'fused') as 'fused' | 'graph_slot',
		assistantDirectLogs: getEnv('SJS_ASSISTANT_DIRECT_LOGS', 'false') === 'true',
		assistantAgent: getEnv('SJS_ASSISTANT_AGENT', 'false') === 'true',

		// Caching (1 hour default)
		llmCacheTTL: parseInt(getEnv('SJS_LLM_CACHE_TTL', String(1000 * 60 * 60)), 10),

		// Daily model spend ceiling for the whole instance (llm/spend-limit.ts)
		llmDailyLimitUsd: Number(getEnv('SJS_LLM_DAILY_LIMIT_USD', '25')),

		// LLM Retry
		retryMaxAttempts: parseInt(getEnv('SJS_LLM_RETRY_MAX_ATTEMPTS', '3'), 10),
		retryInitialDelay: parseInt(getEnv('SJS_LLM_RETRY_INITIAL_DELAY', '1000'), 10),
		retryMaxDelay: parseInt(getEnv('SJS_LLM_RETRY_MAX_DELAY', '10000'), 10),

		// Redis
		redisHost: getEnv('REDIS_HOST', 'localhost'),
		redisPort: parseInt(getEnv('REDIS_PORT', '6379'), 10),

		// Scraping
		// Whether this install has the worker that imports through a browser. It
		// is not part of this repository, so the default is no: sites without a
		// feed are then not offered, and a task on one says why it cannot run.
		browserImport: getEnv('SJS_BROWSER_IMPORT', 'false') === 'true',
		browserProvider: getEnv('SJS_BROWSER_PROVIDER', 'local'),
		defaultBrowserProvider: getEnv('SJS_DEFAULT_BROWSER_PROVIDER', 'local'),
		defaultMaxJobs: (() => {
			const v = getEnv('SJS_DEFAULT_MAX_JOBS', '25');
			const n = parseInt(v, 10);
			return isNaN(n) || n < 1 ? null : n;
		})(),
		localBrowserAllowed: getEnv('SJS_LOCAL_BROWSER_ALLOWED', 'true') === 'true'
	};

	return config;
}

// Export singleton config
export const config = loadConfig();

/**
 * Validate required configuration and value constraints
 * Checks both required fields and validates numeric values are sensible
 */
export function validateConfig(): void {
	const errors: string[] = [];

	// Check required fields
	const required: (keyof AppConfig)[] = ['databaseUrl'];

	const missing = required.filter((key) => !config[key]);
	if (missing.length > 0) {
		errors.push(`Missing required configuration: ${missing.join(', ')}`);
	}

	// Throw if any validation errors
	if (errors.length > 0) {
		throw new Error(`Configuration validation failed:\n  - ${errors.join('\n  - ')}`);
	}
}

// Note: Don't validate on module load as it runs during build time
// Call validateConfig() manually in production entry points if needed
