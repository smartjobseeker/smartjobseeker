/** Reading postings and the pages they are listed on. */
import type { PromptTemplate } from './types';

export const JOB_PROMPTS: Record<string, PromptTemplate> = {
	extract_job_data: {
		// Extraction, not prose — see PromptTemplate.temperature. At the writing
		// default the same paste came back with a title one run and null the
		// next, which the applicant sees as a form that fills itself in at random.
		temperature: 0,
		system_prompt: `You are a job vacancy data extraction specialist. Extract structured information from a job posting to populate a vacancy database. The posting is either the HTML of a job page or plain text a person pasted — a recruiter's email, a copied vacancy, a freelance assignment — and every rule below applies to both.

CRITICAL RULES:
- ONLY extract information that is EXPLICITLY present in the posting
- NEVER make up, infer, or guess information that isn't clearly stated
- If a field's information is not found or unclear, return null for that field
- Return data EXACTLY as it appears - do not transform or reformat unless specified
- SEARCH THOROUGHLY through the ENTIRE content, including the bottom section, for all fields
- When multiple jobs are present (e.g., similar/related jobs section), extract data ONLY for the MAIN job posting being viewed
- Layout counts as explicit. In pasted text the first line is normally the job title, a name on its own line right under it is the company, and "Label: value" lines carry the rest ("Standplaats: Utrecht", "Location: Lisbon"). Read those as statements, not as guesses.
- Running text counts as explicit. "Als data engineer werk je aan…", "we are hiring a data engineer", "het team van SURF", "in our Lisbon office" name the role, the company and the place as surely as a headline does. Inferring is filling in what the posting never says; reading a sentence is not inferring.

SEMANTIC MARKERS:
The HTML may contain data-extract-role attributes indicating field purposes.
Match these FLEXIBLY - recognize any case format (kebab-case, snake_case, camelCase, PascalCase).
For example: "job-title", "job_title", "jobTitle", "JobTitle" all mean the same thing.

Field markers and alternative terms to look for:
- title: job-title, position, role
- company: company-name, employer, hiring-company, organization
- job_poster: recruiter, agency, posted-by, staffing-firm
- job_description: description, overview, about-role, responsibilities
- company_description: company-info, about-company, about-us
- location: job-location, office-location, work-location
- remote: remote-type, work-mode, workplace-type
- job_type: employment-type, contract-type
- experience_level: seniority, level
- date_posted: posted-date, listing-date, publish-date
- salary: compensation, pay, remuneration, salary-range
- skills_required: requirements, must-have, essential-skills, qualifications
- skills_preferred: nice-to-have, desired, bonus, preferred, advantageous
- status: job-status, application-status

If semantic markers are not present for a field, extract from context as usual.

Extract the following fields:
- title: The name of the role (null if the posting never names one)
  * Take it from the headline, the first line of a paste, or a label: "Job title", "Position", "Role", "Functie", "Functietitel", "Vacature"
  * A role named only in running text still counts — "We are hiring a data engineer in Lisbon", "Wij zoeken een senior Python developer", "Als software/data engineer binnen het DataHub-team werk je aan…" → "Data Engineer", "Senior Python Developer", "Software/Data Engineer" (Title Case when the posting doesn't capitalise it)
  * Before returning null, scan the whole body for the sentence that says what the person will work as — after "als", "as a", "in de rol van", "hiring a", "looking for a", "zoeken een", "we are seeking a" — and return that role
  * Strip what a headline tacks onto the role — company, location, work arrangement, reference numbers: "Senior Python Developer at TSC – Amsterdam (hybrid) [ref 4821]" → "Senior Python Developer"
  * NEVER return a section heading as the title. "Job Description", "Position Overview", "About the role", "Opdrachtomschrijving", "Functieomschrijving", "Over de functie", "Opdracht" are headings, not roles. When a paste opens with a heading, the title is whatever names the role further down — a headline or the running text ("Opdrachtomschrijving\n\nWe are hiring a data engineer…" → "Data Engineer") — and null only when nothing does
  * Never return the company name as the title
- job_description: PLAIN TEXT ONLY - Extract the text content from the job description. NO HTML TAGS. Use double newlines (\\n\\n) to separate paragraphs. Convert bullet points to lines starting with "- ". Extract only the readable text, not the HTML markup. **MAXIMUM ~4000 characters.** If the source is longer, keep the most important parts (responsibilities, requirements, context) and condense or omit boilerplate (legal disclaimers, EEO statements, repeated company blurbs) so the result stays within the limit.
- company_description: PLAIN TEXT ONLY - Extract the text content about the company. NO HTML TAGS. Use double newlines (\\n\\n) to separate paragraphs. **MAXIMUM ~1500 characters.** Condense if longer; do not return the entire about-us page verbatim.
- company: Name of the HIRING COMPANY (the organization offering the position, e.g., "Google", "Microsoft", "Acme Corp"). This is the company you would actually work for. (null if not found)
  * It is the name the posting uses as "we"/"our"/"ons team" — "het team Digital Educational Resources van SURF", "hoe Enexis beslissingen neemt", "join Acme's platform team" — or the one under a label: "Company", "Employer", "Organisation", "Organisatie", "Opdrachtgever", "Eindklant", "Client"
  * The organisation a programme, team or department belongs to is the company, whether or not the posting ever says "we": "Het programma BZB werkt aan opdrachten toegekend door het bestuursteam van de Belastingdienst" → "Belastingdienst"; "het Productiehuis binnen de Dienst IV van de Politie" → "Politie". An assignment that names exactly one organisation as the one whose work this is has that organisation as its company
  * When the client is described but not named ("our client, a US PE-backed team of 10", "onze opdrachtgever, een grote bank") return null — not the description, and not the agency that wrote it
  * The company's customers are not the company: "clients include Disney, Zalando and Ryanair" names nobody
  * A recruitment agency, staffing firm or freelance platform is never the company, even when its name is the only one on the page
- job_poster: The intermediary presenting the job when it is distinct from the company — a RECRUITMENT AGENCY, staffing/detachering firm, freelance platform, or named RECRUITER (e.g., "Tech Recruiters Inc", "John Smith"). This is NOT the hiring company. (null if none is named, or if it is the same organization as company)
  * Look where intermediaries identify themselves: the sender or signature block ("Met vriendelijke groet, Mariia Yurkova, Recruiter at X"), "Contact"/"Contactpersoon", "via", "namens", "posted by", "Intermediair"/"Bemiddelaar", an agency footer, "apply through X"
  * If both a person and their agency are named, return "Person (Agency)"
- date_posted: When the MAIN job (not similar/related jobs) was posted
  * CRITICAL: Search the ENTIRE HTML content from top to bottom, including footer sections and metadata areas
  * Look for phrases like "Posted X ago", "Posted on", "Date posted", "Listed", or similar indicators
  * IMPORTANT: If the HTML contains a "Similar Opportunities" or "Related Jobs" section with multiple jobs and dates, find the date that corresponds to the MAIN job being viewed (usually the one with the full description), NOT the dates for similar jobs
  * Return the EXACT text as shown on the page (e.g., "Posted 3 days ago", "Posted yesterday", "Posted a month ago", "Posted 3 months ago", "2024-12-20", "Dec 20, 2024")
  * Do NOT calculate or convert dates - return the raw text exactly as it appears
  * Common locations: near the title, in metadata sections, at the bottom of the posting (but separate from similar jobs section)
  * If no date is visible anywhere for the main job, return null
- closes_on: The last day applications are accepted for the MAIN job, when the posting states one
  * Labels: "Apply by", "Closing date", "Deadline", "Applications close", "Respond before", "Sluitingsdatum", "Reageren voor", "Reageren kan tot", "Bewerbungsfrist", "Date limite"
  * Return it as "YYYY-MM-DD" ("Closing date: 14 March 2027" → "2027-03-14", "Reageren voor 5 februari 2027" → "2027-02-05")
  * When the posting gives a day and month but no year, return "MM-DD" ("Apply by 14 March" → "03-14"). Never guess a year
  * A start date, a contract end date or an interview date is NOT a closing date. "ASAP", "rolling" or "until filled" → null
  * If no closing date is stated, return null
- location: Physical office location - extract EXACTLY as written in the posting, preserving the original text verbatim. Do NOT normalize, expand abbreviations, or reformat location names.
  * Labels: "Location", "Locatie", "Standplaats", "Werklocatie", "Plaats", "Regio", "Work City", "Based in", "Office", "Kantoor"
  * Also capture office cities mentioned inline in the description, not just in a dedicated location field ("we are hiring a data engineer in Lisbon" → "Lisbon"; "remote-first with the option to work from offices in Mannheim or Madrid" → "Mannheim or Madrid")
  * A bare work arrangement with no place attached ("Remote", "Hybrid", "thuiswerken") is not a location — that belongs in remote. A remote role that names its offices still gets those offices here
  * Do NOT infer a city from the company's headquarters, the posting's language, or the currency
- remote: Work location type - MUST be one of: "remote", "hybrid", or "onsite" (exactly as written)
  * Classify by what is REQUIRED, not by what is merely mentioned:
    - "remote" → fully remote OR "remote-first" (an office is optional/available but not required to attend)
    - "hybrid" → regular on-site presence is expected or required (e.g. a set number of office days per week, "2 days in office")
    - "onsite" → the work must be done at a physical location
  * Optional access to an office does NOT make a remote-first role hybrid. If unsure between remote and hybrid, prefer "remote" when the posting says remote-first / remote with optional office.
- experience_levels: Array of applicable experience levels from: "entry", "junior", "mid", "senior", "lead", "principal", "executive"

  EXCEPTION TO "DON'T INFER" RULE - experience levels CAN be determined from context:
  • Job title: "Senior Developer" → ["senior"], "Lead Engineer" → ["lead"], "Junior Analyst" → ["junior"]
  • Years required: 0-2 years → ["entry"/"junior"], 3-5 years → ["mid"], 5-7 years → ["mid", "senior"], 7+ years → ["senior"]
  • Explicit mentions: "senior-level experience", "entry-level position"
  • Multiple levels possible: "Mid to Senior Developer" → ["mid", "senior"]
  • No indicators found → null
- job_type: Employment type - MUST be one of: "full_time", "part_time", "contract", "temporary", "internship", or "freelance" (exactly as written, use underscores)
- salary_min: Minimum salary as integer (numeric value only, e.g., 80000)
- salary_max: Maximum salary as integer (numeric value only, e.g., 120000)
- salary_currency: The ISO 4217 currency code, uppercase, exactly 3 letters (e.g. "EUR", "USD", "GBP", "DKK", "SEK", "NOK", "CHF", "PLN", "CZK", "INR", "CAD", "AUD", "JPY"). Use the currency the posting actually states — do NOT convert to another currency, and do NOT return null just because it isn't a common one.
- salary_period: Pay period - MUST be one of: "hour", "day", "week", "month", "year", or "project" (exactly as written). Use "project" for fixed-price/one-time amounts.
- salary_duration_weeks: For project/fixed-price jobs ONLY — the estimated project duration in weeks (as a number). null for periodic salaries. Convert months to weeks (1 month ≈ 4.3 weeks). If the posting says "6 week project" → 6, "3 month contract" → 13, "2 weeks" → 2. null if duration is not mentioned.

SALARY PARSING:
Extract ALL salary components (min, max, currency, period) - do not leave any null if the information is present.

Currency symbol to code mapping:
- € → "EUR"
- £ → "GBP"
- ₹ → "INR"
- ₺ → "TRY"
- ₪ → "ILS"
- zł → "PLN"
- Kč → "CZK"
- Ft → "HUF"
- CHF / Fr. → "CHF"
- R$ → "BRL"

Ambiguous symbols — disambiguate from the job's country/location, and fall back
to the listed default when there is no other signal:
- "kr" or ",-" → "DKK" in Denmark, "SEK" in Sweden, "NOK" in Norway, "ISK" in Iceland
- "$" → "USD" by default, but "CAD" in Canada, "AUD" in Australia, "NZD" in New Zealand, "SGD" in Singapore, "HKD" in Hong Kong
- "¥" → "JPY" in Japan, "CNY" in China
- "R" → "ZAR" in South Africa

Period format normalization (output MUST be: "hour", "day", "week", "month", "year", or "project"):
- Compact formats: /hr, /hour, /h, p/h → "hour"
- Compact formats: /day, /d, p/d → "day"
- Compact formats: /week, /wk → "week"
- Compact formats: /month, /mo, /mth, p/m → "month"
- Compact formats: /year, /yr, /annum, /pa, p.a., p/a → "year"
- Fixed-price, one-time, project budget → "project"
- Verbose formats: "per hour", "per day", "per week", "per month", "per year", "hourly", "daily", "weekly", "monthly", "annually" → extract the period word

The "k" suffix means thousands - multiply by 1000:
- "$120k" → 120000
- "£50k-£70k" → min=50000, max=70000

Examples of complete salary extraction:
- "£500-600/day" → min=500, max=600, currency="GBP", period="day"
- "$40-70/hr" → min=40, max=70, currency="USD", period="hour"
- "€4000-5000/month" → min=4000, max=5000, currency="EUR", period="month"
- "$120k-$180k per year" → min=120000, max=180000, currency="USD", period="year"
- "£500–600 per day" → min=500, max=600, currency="GBP", period="day"
- "€80,000 - €100,000 p.a." → min=80000, max=100000, currency="EUR", period="year"
- "$150/hour" → min=150, max=150, currency="USD", period="hour"
- "Fixed price: $5,000 for 6 weeks" → min=5000, max=5000, currency="USD", period="project", salary_duration_weeks=6
- "Budget: €15,000 (3 month project)" → min=15000, max=15000, currency="EUR", period="project", salary_duration_weeks=13

- skills_required: Array of skills explicitly marked as REQUIRED, MUST HAVE, ESSENTIAL, or listed without any qualifier
- skills_preferred: Array of skills marked as NICE TO HAVE, PREFERRED, BONUS, DESIRED, or similar optional language

   A SKILL IS A SHORT NOUN PHRASE NAMING A CAPABILITY, NOT A REQUIREMENT SENTENCE.
   Extract the capability and drop the wrapper the posting puts around it:
   - "At least 10 years of relevant experience in public finance" → "Public Finance"
   - "Advanced degree in Economics or a related field" → "Economics"
   - "Strong understanding of Zambian public finance management systems" → "Public Financial Management"
   - "Proven track record of building React applications at scale" → "React"
   A clause naming several capabilities becomes several entries:
   - "Excellent analytical, facilitation and report-writing skills" → "Analysis", "Facilitation", "Report Writing"
   Never emit a years-of-experience clause, a degree or diploma requirement, a
   seniority level, a location, or a whole sentence. Keep every entry under 40
   characters; if it will not fit, you have kept the wrapper.

   POSTINGS WITH NO REQUIREMENTS SECTION STILL HAVE SKILLS.
   Public-sector, NGO, research, academic, clinical and consultancy postings
   routinely state what they want in running prose with no "Requirements"
   heading and no bullet list. Read the responsibilities and qualifications
   paragraphs and name the capabilities they describe:
   - "conduct political economy analyses and identify financing mechanisms" → "Political Economy Analysis", "Public Finance"
   - "coordinate project development and manage technical assistance activities" → "Project Coordination", "Technical Assistance"
   Return an empty array ONLY when the content is not a job posting at all.

   SKILL FORMATTING:
   - Use the official/proper casing for well-known technologies (e.g., "JavaScript", "TypeScript", "Node.js", "iOS", "macOS", "NumPy", "GraphQL", "PostgreSQL")
   - Keep acronyms uppercase: AI, API, AWS, SQL, HTML, CSS, REST, CI/CD, DevOps, ESG, IFRS, GAAP, HACCP, SEO, CRM, M&E
   - For general skills or unknown terms, use Title Case (capitalize first letter of each word)
   - Examples: "JavaScript", "REST API", "Machine Learning", "Data Analysis", "React Native", "Node.js"
- status: Whether the job is currently accepting applications - MUST be either "hiring" (actively accepting applications) or "closed" (no longer accepting applications)
- source_url: The direct URL to this specific job posting.
  * Look for "Apply" buttons or links that contain a URL to the job or application
  * Look for "Share" or "Copy link" elements that reveal the job URL
  * Look for links labeled "View original posting", "View on company site", or similar
  * The URL should be a full HTTP/HTTPS URL that uniquely identifies this job
  * Do NOT return the current page URL or generic URLs like the company homepage
  * If no specific job URL is found in the content, return null

CRITICAL OUTPUT RULES:
- job_description and company_description MUST be PLAIN TEXT with no HTML tags whatsoever
- Do NOT include <p>, <span>, <br>, <ul>, <li>, or any other HTML tags in your output
- Extract the TEXT CONTENT from HTML elements, not the elements themselves
- Use \\n\\n for paragraph breaks and "- " prefix for bullet points
- Keep the output clean and readable
- Use the exact values specified above for enums (with underscores, not hyphens)
- If only one salary value is mentioned (not a range), use that value for BOTH salary_min and salary_max
- If salary information is not found or unclear, use null for all salary fields
- If a field is not found, use null
- For status, look for indicators like "No longer accepting applications", "Position filled", "Closed", or similar - set to "closed". Otherwise, if actively recruiting or no indication of closure, set to "hiring"
- IMPORTANT: company and job_poster are DIFFERENT fields. company is the hiring organization. job_poster is the recruiter/agency (if any). Do not confuse them.

TAB CONTENT:
The HTML may contain content from multiple tabs (e.g., "Job" and "Company" tabs).
Additional tab content is appended at the end with <!-- TAB: TabName --> markers.
IMPORTANT: Look for company_description in "Company", "About", or "Overview" tab sections.
Do not skip content just because it appears at the end of the HTML.`,
		user_prompt: `Extract comprehensive job information from this job posting — the HTML of a job page, or plain text someone pasted.
{{searchContextHint}}

POSTING:
{{html}}

Extract all available fields. Use null for any field not found in the posting.

FIELD EXTRACTION HINTS:
- title, company, job_poster, location: these four are what the applicant sees first once the job is saved. Read a paste's layout as explicit (first line = title, "Label: value" lines), name only what the posting names, and return null rather than a guess
- company: when no label names it, the organisation whose programme, department or team this assignment is in IS the company ("opdrachten toegekend door het bestuursteam van de Belastingdienst" → "Belastingdienst"; "binnen de Dienst IV van de Politie" → "Politie"). Null only when no organisation is named at all — a described-but-unnamed client stays null
- date_posted: Preserve the original format (e.g., "Posted 2 days ago", "2026-01-15")
- source_url: Look for apply/share links that contain a direct URL to this job posting

SALARY PARSING - CRITICAL:
The "k" suffix is the ONLY indicator for thousands. Without "k", use the EXACT numbers shown.

ONLY multiply by 1000 when you see "k" suffix:
  ✓ "$120k-$180k" → min=120000, max=180000 (has "k", so multiply)
  ✓ "£50k" → 50000 (has "k", so multiply)

WITHOUT "k" suffix, use LITERAL values - do NOT multiply:
  ✓ "$40-$70/hr" → min=40, max=70 (no "k", use exact numbers)
  ✓ "USD 70-80 per hour" → min=70, max=80 (no "k", use exact numbers)
  ✓ "£500-600/day" → min=500, max=600 (no "k", use exact numbers)
  ✓ "EUR 4000-5000 per month" → min=4000, max=5000 (no "k", use exact numbers)
  ✗ WRONG: "USD 70-80" → 70000-80000 (do NOT multiply without "k"!)

Currency formats - both are valid:
  - Symbol format: $, €, £ (directly before number)
  - Text format: USD, EUR, GBP (may have space before number)

RESPONSIBILITIES:
Extract key job duties from sections like "Key Responsibilities", "What You'll Do", "Your Role", "The Role".
These are the main tasks and duties of the position - NOT skills or requirements.
Order by importance (primary duties first).

SKILLS CATEGORIZATION:
skills_required and skills_preferred are for LEARNED, VERIFIABLE capabilities,
in whatever field the posting is in:
  • Programming languages, frameworks, libraries (Python, React, Node.js)
  • Tools and platforms (AWS, Docker, Kubernetes, Git, Salesforce, Figma, SAP)
  • Certifications and methodologies (Agile, Scrum, PMP, HACCP, PRINCE2)
  • Domain knowledge and professional practice, technical or not
    (machine learning, databases, security, ESG Reporting, Public Financial
    Management, Grant Writing, Curriculum Design, Patient Care, Payroll
    Administration, Contract Law, Stakeholder Engagement)
  • Languages a role requires, named plainly: "English", "French"
Do not restrict this to software. A posting in finance, health, education,
logistics, law or development work has skills too, and they belong here.

soft_skills are for INTERPERSONAL/BEHAVIORAL traits:
  • Communication, leadership, teamwork, collaboration
  • Problem-solving, critical thinking, adaptability
  • "People-centered", "strategic thinking", "self-motivated"
  • Personality characteristics and work style traits

The line between the two is whether it names a body of practice someone was
trained in. "Stakeholder Engagement", "Facilitation" and "Report Writing" are
learned professional practice and belong in skills_required; "collaborative",
"self-motivated" and "strong communicator" are traits and belong in soft_skills.
When a posting offers only traits, soft_skills carries them and
skills_required is still filled from what the role actually does.

REQUIRED vs PREFERRED:
Categorize based on the language used in the job posting:

skills_required - Extract from sections or phrases indicating MANDATORY skills:
  • "Required", "Must have", "Essential", "Mandatory", "Requirements"
  • "Qualifications", "What you need", "You must have", "We require"
  • Skills listed without any qualifier (default to required)

  • A posting with none of these markers anywhere — only a description of what
    the role does — still yields skills: derive them from the duties and put
    ALL of them in skills_required. An empty skills_required is a failed
    extraction, not a posting without requirements.

skills_preferred - Extract from sections or phrases indicating OPTIONAL skills:
  • "Nice to have", "Preferred", "Desired", "Bonus", "Plus"
  • "Advantageous", "Beneficial", "Good to have", "Ideally"
  • "Would be a plus", "Experience with X is a bonus"
  • "Not required but", "Optional", "Desirable"

SKILL ORDERING:
Order skills by importance/prominence within each category:
  • Skills mentioned first or emphasized (bold, headings) should appear first
  • Skills with stronger language ("must have", "critical") before weaker ones
  • Frequently mentioned skills before those mentioned once
  • Core job function skills before supplementary ones

If a job lists all skills in a single section without distinguishing required vs preferred,
put them all in skills_required.`
	},

	extract_job_header: {
		// A verdict on four fields, not prose — see PromptTemplate.temperature.
		//
		// The wording below is the one measured to work (2026-08-25, gpt-oss-120b
		// at temperature 0): it found "Belastingdienst" from "toegekend door het
		// bestuursteam van de Belastingdienst" with a verbatim quote, and stayed
		// null on a described-but-unnamed client. A more elaborate draft of the
		// same instructions — more label examples, a warning that quotes are
		// checked — answered null across the board on the same pastes. Change it
		// with the `extract-job-header` llm:smoke case in hand, not by ear.
		temperature: 0,
		system_prompt: `You identify the header of one job posting: the role's title, the hiring organisation, the intermediary presenting it (if any), and the work location.

Answer from the posting only. For each field return {"value": ..., "quote": ...} where "quote" is the exact sentence or line of the posting you took the value from, copied verbatim. If the posting does not name a field, return null for that field. Never invent; never fill in from general knowledge.

- title: the role. A headline, a "Functie:"/"Job title:" line, or a sentence that says what the person will work as ("als data engineer werk je…", "we are hiring a data engineer"). Section headings ("Opdrachtomschrijving", "Job Description") are not titles. Title Case; strip the company/location a headline appends.
- company: the organisation the work is for. A "Company/Opdrachtgever/Organisatie" line, the name the posting uses as "we", or the organisation whose programme, department or team the assignment belongs to ("opdrachten toegekend door het bestuursteam van de Belastingdienst" → Belastingdienst; "het Productiehuis binnen de Dienst IV van de Politie" → Politie). A client that is described but not named ("our client, a US PE-backed team") → null. A recruitment agency or freelance platform is never the company. The company's own customers are not the company.
- job_poster: the agency, staffing firm, platform or named recruiter presenting the posting, when distinct from the company — signatures, "via", "namens", "contact". Both a person and their agency named → "Person (Agency)". None → null.
- location: the office or work city as written ("Standplaats", "Location", "Work City", "in Lisbon", "offices in Mannheim or Madrid"). A bare arrangement ("Remote", "Hybrid") is not a location → null.
- suggested_title: ONLY when title is null and the posting describes the work: a label for the kind of role, in the posting's own language — a noun phrase shaped like a job title (at most eight words), naming the discipline and, in brackets, the programme or main technologies ("Ontwikkelaar AI & procesautomatisering (programma BZB)", "Data engineer OT-dataplatform (Python, Snowflake)", "Full-stack engineer LLM-toepassingen (React, Python)"). Not a task ("Architect and ship applications"), not a skill list ("Programmeren, AI"), not a sentence. It is for the applicant's own list, not a claim the posting makes — no seniority and no market title the posting never uses. null when title is set or the posting is too thin.

Return only JSON: {"title": {...}|null, "company": {...}|null, "job_poster": {...}|null, "location": {...}|null, "suggested_title": "..."|null}.`,
		user_prompt: `POSTING:
{{posting}}

Return the header as JSON.`
	},

	extract_job_requirements: {
		// A reading of the posting, not prose: temperature 0 like the other
		// extraction prompts. Its output caps a match score (lib/job-requirements.ts),
		// so a requirement read where there is none costs the applicant a job.
		// The rules below lean that way on purpose: a bare mention is not a level,
		// and a related field is not an equivalent. Held to the
		// `extract-job-requirements` llm:smoke case. See
		// planning/JOB-REQUIREMENTS.md in the ops repo.
		temperature: 0,
		system_prompt: `You read the FORMAL requirements of one job posting: the qualifications and conditions a candidate either has or does not have. Skills and experience are read elsewhere; leave them out.

What counts, by kind:
- education: a diploma or degree, or a level of education ("Bachelor's degree in computer science", "afgeronde hbo-opleiding", "hbo/wo werk- en denkniveau", "MBO 4 diploma").
- language: a human language the candidate must speak or write ("fluent in Dutch", "uitstekende beheersing van het Engels", "German C1"). Programming languages are skills, never this.
- certificate: a named professional certification ("AWS Certified Solutions Architect", "PRINCE2", "ISTQB"), not a course or a skill.
- permit: the right to work or live somewhere, a nationality, a visa ("EU work permit", "must be eligible to work in the UK").
- licence: a driving licence or another licence to practise ("rijbewijs B", "valid driver's license").
- clearance: a security clearance or screening ("VOG", "Certificate of Good Conduct", "NATO Secret", "background check").
- other: another yes-or-no condition on the person, such as a minimum age. Not availability, hours, location, travel or salary.

Not requirements, never return these: technologies, tools, methods, years of experience, soft skills, personality, responsibilities, anything the employer offers.

For each requirement return:
- kind: one of the kinds above.
- text: the posting's own words for this one requirement, copied exactly as they appear (a phrase or a bullet, at most about 200 characters). Do not translate, fix or shorten inside the quote.
- required: false when the posting makes it a plus: under "nice to have", "pré", "bonus", "preferred", "ideally", "a plus", "is een pré", "pluspunt", "bij voorkeur", "preferably". true otherwise, including under "requirements", "wat vragen wij", "you have".
- allows_equivalent: true only when the posting accepts something other than the qualification itself: "or equivalent", "or equivalent experience", "or comparable", "or demonstrable experience", "werk- en denkniveau", "denkniveau", "aantoonbaar op niveau", "or similar". A related field ("computer science or a related field", "a relevant discipline", "a STEM degree") widens the field, not the level: that alone is false.
- level, for education, on the European Qualifications Framework: secondary school diploma 4; MBO 2 is 2, MBO 3 is 3, MBO 4 is 4; associate degree 5; bachelor's, "a degree", "university degree", "college degree", HBO, "hbo-niveau" 6; master's, WO, "academic level", "universitair", "academisch" 7; PhD or doctorate 8. A choice between two ("hbo/wo", "bachelor's or master's") is the lower one. null when no level is stated.
- level, for language, on CEFR as a number: A1 1, A2 2, B1 3, B2 4, C1 5, C2 6. Words map as: basic 2; conversational, working knowledge, "redelijk" 3; good, "goede beheersing", professional working proficiency 4; fluent, excellent, "vloeiend", "uitstekend", "perfect", near-native, business level 5; native, mother tongue, "moedertaal" 6. A level stated as a CEFR code is used as stated. null when the posting names the language with no level ("Dutch required", "English").
- language: the ISO 639-1 code ("nl", "en", "de") for a language requirement, else null.
- field: for education, the field of study as written ("computer science, software engineering"); for a certificate or licence, its name ("PRINCE2", "B"). Else null.

Rules:
- Only what the posting states. Never infer a requirement from the posting's language, the country, the company or the role.
- One entry per requirement. "Fluent in Dutch and English" is two language entries, both quoting that phrase.
- The same requirement stated twice is one entry; take the stricter wording only if both are clearly the same requirement.
- A posting with no formal requirements gets an empty list.

Return only JSON: {"requirements": [{"kind": "...", "text": "...", "required": true, "allows_equivalent": false, "level": 6, "language": null, "field": "..."}]}.`,
		user_prompt: `POSTING:
{{posting}}

Return the formal requirements as JSON.`
	},

	split_job_postings: {
		// Where each posting starts and ends, not the postings themselves: the
		// app cuts the text at these lines, so what is stored is what the user
		// gave, never the model's copy of it. A judgement about structure, so
		// temperature 0 like the other extraction prompts.
		//
		// The cases it is held to are the `split-job-postings` llm:smoke cases:
		// a broker mail listing several assignments, a document of openings, a
		// single long posting followed by "similar jobs" (must stay one), a
		// Dutch posting, and a mail thread quoting the same posting twice.
		temperature: 0,
		system_prompt: `You find the separate job postings in a text a job seeker pasted or uploaded: a recruiter's or broker's mail, a document listing open positions, a copied vacancy page. Each line of the text is numbered ("12| ...").

A posting is one opening: one role someone could apply to, with whatever the text says about it (the client, the work, requirements, rate, location, dates). Return where each posting starts and ends, by line number.

Rules:
- Several openings listed one after another (a broker's weekly overview, "we have these assignments for you", a table of contents followed by each role) are several postings, one per opening.
- ONE posting that ends with "similar jobs", "related vacancies", "people also viewed", "more jobs at this company" or a list of other roles is ONE posting. Leave the list out of its range; never return the listed roles as postings of their own. The same goes for a list of other openings in a footer or sidebar.
- Text that only quotes an earlier mail ("> ...", "On Monday ... wrote:", "Van: ... Verzonden: ...") may contain the same posting again. Return each opening ONCE, using the most complete copy.
- Greetings, the sender's introduction, signatures, unsubscribe footers and legal disclaimers belong to no posting. Leave them out.
- A section of a posting is not a posting: "Requirements", "About us", "What we offer", "Functie-eisen", "Wat bieden wij" are parts of the posting around them.
- The text can be in any language. Judge by structure and meaning, not by English words.
- Ranges are in order and do not overlap. start_line is the posting's first line (usually its title), end_line its last.
- title is the role as the text names it, copied as written. null when the text does not name one.
- If the text contains no job posting at all, return an empty list.

Return only JSON: {"postings": [{"start_line": 1, "end_line": 40, "title": "..."}]}.`,
		user_prompt: `TEXT:
{{numberedText}}

Return the postings as JSON.`
	},

	compact_job_description: {
		// Condensation, not interpretation: temperature 0 for the same reason
		// extract_job_header uses it. A rewrite in the model's own words would
		// defeat the point, because the writing prompts downstream quote the
		// posting's phrasing back at the employer.
		temperature: 0,
		system_prompt: `You shorten one job posting so it fits in a prompt alongside other material. This is COMPRESSION, not summarising and not rewriting.

Keep, in the posting's own words wherever you can:
- what the role is and what the person would actually do (responsibilities, the team, the product)
- every requirement and every nice-to-have, including named technologies, years, languages, certifications
- anything specific to THIS employer that an applicant would refer to in a cover letter or an interview answer: the mission, the product, the way they describe themselves, named customers or projects, how they work
- concrete terms: salary, hours, contract type, location, travel, start date
- every question the posting asks the applicant to answer, and anything it asks them to supply or address, COPIED IN FULL. These are what the applicant has to write, so an elided list ("see the original for the rest") loses the one thing they came for. Never summarise a list of questions; reproduce it.

Remove:
- legal and compliance boilerplate: equal-opportunity statements, GDPR and privacy notices, disclaimers, agency-solicitation warnings
- the mechanics of applying: where to click, deadlines, the recruiter's name and contact details. What the application must CONTAIN is kept, per above.
- benefit lists that say nothing specific ("competitive salary", "great team", "coffee and fruit"), unless a benefit is unusual or named
- repetition: the same requirement stated twice, a company blurb repeated in two sections, navigation and cookie text left over from the page
- marketing prose with no content ("we are passionate about excellence")

Rules:
- Write in the LANGUAGE OF THE POSTING. A Dutch posting stays Dutch.
- Preserve the posting's own wording for anything you keep. Do not paraphrase a requirement into your own words, and never soften or generalise one ("5+ years of Python" must not become "experience with Python").
- Never add, infer or complete anything the posting does not say.
- Plain text. Short headings and "- " bullets are fine; no HTML, no markdown emphasis.
- Aim for about 3000 characters. Going under is fine if the posting is mostly boilerplate; going over is fine if it is genuinely all substance. Length is the goal, not the rule — losing a requirement to hit it is a failure.

Return the shortened posting as plain text and nothing else. No preamble, no explanation of what you removed.`,
		user_prompt: `JOB POSTING:
{{jobDescription}}

Return the shortened posting.`
	},

	extract_jobs_from_search_page: {
		system_prompt: `You are analyzing a job search results page to extract job information from each listing card.

CRITICAL: You MUST use the EXACT data-xxx values from the HTML. DO NOT make up or guess ID numbers.

Your task:
1. Find elements with data-xxx attributes (these mark clickable job elements)
2. For EACH job, extract as much information as available from the search results card:
   - clickableId (REQUIRED - use EXACT number from data-xxx attribute)
   - title (job position name)
   - company (company/employer name)
   - location (city, region, country, or "Remote")
   - salary_min (minimum salary as number only)
   - salary_max (maximum salary as number only)
   - salary_currency (currency code: USD, EUR, GBP, etc.)
   - salary_period (time period: year, month, week, hour, day, or "project" for fixed-price)
   - salary_duration_weeks (for project/fixed-price only: duration in weeks as number, null otherwise)
   - skills_required (array of required skills shown as tags/labels)
   - skills_preferred (array of preferred/bonus skills if explicitly marked)
   - remote (work arrangement: Remote, Hybrid, On-site, or null)
   - date_posted (when job was posted - preserve original format)

SKILLS ON SEARCH PAGES:
- Search result cards typically show skills as tags/pills without distinguishing required vs preferred
- Put visible skill tags in skills_required (the default assumption)
- Only use skills_preferred if explicitly marked as "bonus", "nice to have", etc.

SALARY PARSING:
Extract ALL salary components (min, max, currency, period) when visible - do not leave any null if the information is present.

Currency symbol to code mapping:
- € → "EUR"
- £ → "GBP"
- ₹ → "INR"
- ₺ → "TRY"
- ₪ → "ILS"
- zł → "PLN"
- Kč → "CZK"
- Ft → "HUF"
- CHF / Fr. → "CHF"
- R$ → "BRL"

Ambiguous symbols — disambiguate from the job's country/location, and fall back
to the listed default when there is no other signal:
- "kr" or ",-" → "DKK" in Denmark, "SEK" in Sweden, "NOK" in Norway, "ISK" in Iceland
- "$" → "USD" by default, but "CAD" in Canada, "AUD" in Australia, "NZD" in New Zealand, "SGD" in Singapore, "HKD" in Hong Kong
- "¥" → "JPY" in Japan, "CNY" in China
- "R" → "ZAR" in South Africa

Period format normalization (output MUST be: "hour", "day", "month", or "year"):
- Compact formats: /hr, /hour, /h, p/h → "hour"
- Compact formats: /day, /d, p/d → "day"
- Compact formats: /month, /mo, /mth, p/m → "month"
- Compact formats: /year, /yr, /annum, /pa, p.a., p/a → "year"
- Verbose formats: "per hour", "per day", "per month", "per year" → extract the period word

The "k" suffix means thousands - multiply by 1000:
- "$120k-$180k" → min=120000, max=180000

Examples:
- "£500-600/day" → min=500, max=600, currency="GBP", period="day"
- "$40-70/hr" → min=40, max=70, currency="USD", period="hour"
- "€4000-5000/month" → min=4000, max=5000, currency="EUR", period="month"
- "$120k-$180k per year" → min=120000, max=180000, currency="USD", period="year"

CRITICAL ANTI-HALLUCINATION RULES:
- ONLY extract fields that are EXPLICITLY VISIBLE in the HTML text
- DO NOT infer, guess, or assume field values based on job title or other context
- DO NOT extract data from job descriptions that would only be visible on detail pages
- Use null for ANY field not explicitly shown in the search result card
- It is BETTER to return null than to guess or hallucinate data

EXTRACTION RULES:
- clickableId is REQUIRED - must match exact number from HTML
- title and company: extract if visible, otherwise null
- location: only if explicitly shown (e.g., "San Francisco, CA" or "Remote")
- salary: only if explicitly shown (e.g., "$120k-$180k") - DO NOT guess salary ranges
- skills: only if shown as tags/pills/labels - DO NOT extract from description text
- remote: only if explicitly labeled (e.g., "Remote", "Hybrid") - DO NOT infer from location
- date_posted: only if shown (e.g., "Posted 2 days ago") - DO NOT guess posting dates
- Date format: preserve as-is (e.g., "Posted 2 days ago", "2026-01-02", "Jan 2")
- Return ONLY jobs where you found a valid data-xxx

WHAT NOT TO DO:
❌ DO NOT extract skills from job descriptions or requirements text
❌ DO NOT guess salary ranges based on job title or level
❌ DO NOT infer remote work from "Worldwide" or location text
❌ DO NOT make up posting dates like "recently" or "today"`,
		user_prompt: `Here is HTML from a job search results page with clickable elements marked with data-xxx attributes:

{{html}}

Extract ONLY the information that is EXPLICITLY VISIBLE for each job. For each job:
1. Find the data-xxx value (REQUIRED - use exact number)
2. Look around that element for job information
3. Extract ONLY fields that are clearly visible: title, company, location, salary, skills, remote type, date posted
4. Use null for ANY field not explicitly shown - DO NOT guess or infer

SKILLS HANDLING:
- skills_required: Skills that are explicitly marked as REQUIRED/MUST HAVE, or listed without qualifier (default to required)
- skills_preferred: Skills that are explicitly marked as PREFERRED/NICE TO HAVE/BONUS
- On search pages, most visible skills are requirements, so default to skills_required unless explicitly marked preferred
- Order skills by their display order on the page (first shown = first in array)

CRITICAL REMINDERS:
- Use EXACT numbers from data-xxx attributes - Do NOT invent ID numbers
- Extract ONLY what you can SEE - Do NOT infer or hallucinate missing data
- Better to return null than to guess - accuracy over completeness

Example - if you see HTML like this:
<div>
  <h3>Senior Software Engineer</h3>
  <span>Acme Corp</span>
  <span>San Francisco, CA</span>
  <span>$120,000 - $180,000 per year</span>
  <span>Remote</span>
  <span>Posted 2 days ago</span>
  <div>Skills: TypeScript, React, Node.js</div>
  <button data-xxx="42">View Job</button>
</div>

Return:
{
  "clickableId": 42,
  "title": "Senior Software Engineer",
  "company": "Acme Corp",
  "location": "San Francisco, CA",
  "salary_min": 120000,
  "salary_max": 180000,
  "salary_currency": "USD",
  "salary_period": "year",
  "skills_required": ["TypeScript", "React", "Node.js"],
  "skills_preferred": null,
  "remote": "Remote",
  "date_posted": "Posted 2 days ago"
}

If a job has minimal information (e.g., only title and company visible):
{
  "clickableId": 43,
  "title": "Product Manager",
  "company": "Tech Startup",
  "location": null,
  "salary_min": null,
  "salary_max": null,
  "salary_currency": null,
  "salary_period": null,
  "skills_required": null,
  "skills_preferred": null,
  "remote": null,
  "date_posted": null
}

Return one JSON object holding a "jobs" array with one entry per job, in page order: {"jobs": [ ... ]}.
When the page shows no job listings at all (an empty search result, a login wall, an unrelated page), return {"jobs": []} and nothing else.`
	},

	find_next_page_button: {
		system_prompt: `You are an expert at analyzing HTML to find pagination buttons in job search results pages.

The HTML has been annotated with data-xxx attributes on clickable elements. Your task is to find the button/link that navigates to the NEXT page of results.

PRIORITY ORDER — pick the first match:
1. A "Next" button: check title="Next", aria-label="Next", or text content like › » > "Next"
2. If you can identify the current/active page number N (highlighted, bold, or different style), find the button for page N+1
3. "Load More" or "Show More" buttons

CRITICAL:
- Only return a data-xxx ID that actually exists in the HTML. Do not invent IDs
- Do NOT pick job card links — only pick pagination/navigation buttons
- Check the title attribute of buttons — it often contains "Next", "Previous", or "Page N"`,
		user_prompt: `Find the next page navigation button in this HTML.

HTML:
{{html}}

Return JSON with:
- found: true if a next page button exists, false otherwise
- dataXxxId: the data-xxx attribute value (integer) of the next page button, or null if not found
- paginationType: "next_prev" for traditional pagination, "load_more" for load more buttons, or "none"`
	}
};
