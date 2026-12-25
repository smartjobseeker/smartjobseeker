/**
 * The regions, with the names and patterns that mean each of them.
 */
import type { TaxonomyCategory } from './types';

export const REGIONS: TaxonomyCategory = {
	values: [
		{
			canonical: 'us',
			label: 'US',
			aliases: [
				{ text: 'us' },
				{ text: 'usa' },
				{ text: 'united states' },
				{ text: 'united states of america' },
				// Bare "America" — 6 rows on preview, the single largest gap. Exact
				// match only, so it cannot claim "Latin America" (which owns its own
				// exact alias anyway) or "South America".
				{ text: 'america' },
				{ text: 'nyc' }
			],
			patterns: [
				// Spelled-out New Mexico. Needed on its own because the state-code
				// rule below only sees "NM", and Latin America's `mexico` pattern
				// carries a `(?<!new )` guard to stay off it — so without this the
				// state resolved to null from both directions.
				{ pattern: 'new mexico', mode: 'includes' },
				// US state/territory codes after a comma OR semicolon, as a WHOLE
				// token: "Austin, TX", "Boston, MA 02101", "SF; LA; NY". The trailing
				// \\b is what keeps ", ne" from matching ", netherlands" and ", de"
				// from matching ", denmark" — a plain substring match classified every
				// country whose name starts with a state code as US. Widening the
				// separator class is safe precisely because \\b, not the comma, is
				// what does the disambiguating.
				{
					pattern:
						'[,;]\\s*(?:a[klrz]|c[aot]|d[ce]|fl|ga|hi|i[adln]|k[sy]|la|m[adeinost]|n[cdehjmvy]|o[hkr]|pa|ri|s[cd]|t[nx]|ut|v[at]|w[aivy])\\b',
					mode: 'regex'
				},
				{ pattern: ', usa', mode: 'includes' },
				// Full state names and major cities without state abbrev
				{ pattern: 'texas', mode: 'includes' },
				{ pattern: 'california', mode: 'includes' },
				{ pattern: 'new york', mode: 'includes' },
				{ pattern: 'florida', mode: 'includes' },
				{ pattern: 'virginia', mode: 'includes' },
				{ pattern: 'washington', mode: 'includes' },
				{ pattern: 'colorado', mode: 'includes' },
				{ pattern: 'massachusetts', mode: 'includes' },
				{ pattern: 'illinois', mode: 'includes' },
				{ pattern: 'north america', mode: 'includes' },
				{ pattern: 'united states', mode: 'includes' },
				// Major US cities. There were state names here but no city names, so a
				// bare "San Francisco" or "Boston" classified as nothing at all.
				// Deliberately omitting names that are equally a UK city — Birmingham,
				// Manchester, Cambridge — since those would be a coin flip.
				{
					pattern:
						'\\b(san francisco|boston|chicago|seattle|austin|denver|atlanta|los angeles|san diego|san jose|philadelphia|phoenix|dallas|houston|miami|minneapolis|detroit|baltimore|pittsburgh|nashville)\\b',
					mode: 'regex'
				},
				// "US Remote", "US - Remote", "BOSTON - USA (REMOTE)". The suffix strip
				// only removes a parenthesised "(Remote)", so these arrived as
				// "us - remote" and matched no alias. Word-bounded so that "us" cannot
				// claim "Uster" and "usa" cannot claim "usability".
				{ pattern: '^us\\b', mode: 'regex' },
				{ pattern: '\\busa\\b', mode: 'regex' },
				// The mirror of the above: "Remote US" puts the country last. Anchored
				// to the end and word-bounded, so "Belarus" and "Aarhus" cannot match —
				// neither has a boundary before the "us".
				{ pattern: '\\bus$', mode: 'regex' },
				// More full state names, in the same spirit as the block above.
				{ pattern: 'arizona', mode: 'includes' },
				{ pattern: 'maryland', mode: 'includes' },
				{ pattern: 'district of columbia', mode: 'includes' },
				// Territories. Puerto Rico and Guam file under US for hiring purposes —
				// US employment law, no visa for US citizens — even though Guam sits in
				// the Pacific. Filed by who can take the job, not by longitude.
				{ pattern: 'puerto rico', mode: 'includes' },
				{ pattern: 'guam', mode: 'includes' },
				// Bare city names, from auditing dev's 86 unclassified locations. Only
				// cities whose name does not also name a place elsewhere that this
				// product plausibly sees — `alexandria` (Egypt), `cambridge` (UK) and
				// `jamaica` (the country, and a Queens neighbourhood) are deliberately
				// absent for exactly that reason.
				{ pattern: 'brooklyn', mode: 'includes' },
				{ pattern: 'palo alto', mode: 'includes' },
				{ pattern: 'mountain view', mode: 'includes' },
				{ pattern: 'sunnyvale', mode: 'includes' },
				{ pattern: 'menlo park', mode: 'includes' },
				{ pattern: 'san bruno', mode: 'includes' },
				{ pattern: 'redwood city', mode: 'includes' },
				{ pattern: 'santa monica', mode: 'includes' },
				{ pattern: 'sausalito', mode: 'includes' },
				{ pattern: 'pleasanton', mode: 'includes' },
				{ pattern: 'boca raton', mode: 'includes' },
				{ pattern: 'bothell', mode: 'includes' },
				{ pattern: 'glen cove', mode: 'includes' },
				{ pattern: 'overland park', mode: 'includes' },
				{ pattern: 'schaumburg', mode: 'includes' },
				{ pattern: 'eagan', mode: 'includes' },
				{ pattern: 'raleigh', mode: 'includes' },
				{ pattern: 'milwaukee', mode: 'includes' },
				{ pattern: 'louisville', mode: 'includes' },
				{ pattern: 'wilmington', mode: 'includes' },
				{ pattern: 'saint augustine', mode: 'includes' },
				{ pattern: 'oklahoma city', mode: 'includes' },
				{ pattern: 'fort wayne', mode: 'includes' },
				{ pattern: 'fort atkinson', mode: 'includes' },
				// Exact only: too short to match as a substring safely.
				{ pattern: '^reno$', mode: 'regex' },
				{ pattern: '^reston$', mode: 'regex' }
			]
		},
		{
			// Canada is its own region rather than part of a merged "North America".
			// `region` is not a geography label — it keys REGION_CURRENCIES, and USD
			// is not CAD, so a merged bucket has no correct currency. It is also a
			// separate labour market, exactly like the uk/western_europe split below.
			// The UI is free to present "North America" as us OR canada; that grouping
			// is recoverable, whereas a merged value is not.
			//
			// ORDER MATTERS: this sits AFTER `us` on purpose. "Ontario, CA" is Ontario,
			// California and "Vancouver, WA" is in Washington state — both are caught by
			// the US state-code rule above before anything here can claim them. It sits
			// BEFORE `uk` for the mirror reason: "London, Ontario, Canada" must not be
			// taken by the uk `london` pattern.
			canonical: 'canada',
			label: 'Canada',
			aliases: [
				{ text: 'canada' },
				// ISO alpha-3, exact-match only.
				{ text: 'can' }
			],
			patterns: [
				{ pattern: 'canada', mode: 'includes' },
				{ pattern: 'toronto', mode: 'includes' },
				{ pattern: 'montreal', mode: 'includes' },
				{ pattern: 'montréal', mode: 'includes' },
				{ pattern: 'vancouver', mode: 'includes' },
				{ pattern: 'ottawa', mode: 'includes' },
				{ pattern: 'calgary', mode: 'includes' },
				{ pattern: 'edmonton', mode: 'includes' },
				{ pattern: 'winnipeg', mode: 'includes' },
				// Provinces, comma-prefixed. A bare "ontario" would collide with
				// Ontario, California — the comma is what makes these safe.
				{ pattern: ', ontario', mode: 'includes' },
				{ pattern: ', quebec', mode: 'includes' },
				{ pattern: ', québec', mode: 'includes' },
				{ pattern: ', british columbia', mode: 'includes' },
				{ pattern: ', alberta', mode: 'includes' },
				{ pattern: ', nova scotia', mode: 'includes' },
				// ISO alpha-3 as a prefix: "CAN, Windsor". The bare code is an exact
				// alias above, which cannot reach a qualified form — and a bare
				// `windsor` pattern is unavailable here, since Windsor is also English.
				{ pattern: '^can[,;]', mode: 'regex' },
				{ pattern: 'swift current', mode: 'includes' },
				{ pattern: "st john's", mode: 'includes' },
				{ pattern: 'st. john\u2019s', mode: 'includes' },
				{ pattern: 'st john\u2019s', mode: 'includes' }
			]
		},
		{
			canonical: 'uk',
			label: 'UK',
			aliases: [
				{ text: 'uk' },
				{ text: 'united kingdom' },
				{ text: 'great britain' },
				{ text: 'england' },
				{ text: 'scotland' },
				{ text: 'wales' },
				{ text: 'northern ireland' },
				// ISO alpha-3. Exact-match only, so this cannot claim a substring.
				{ text: 'gbr' },
				// British Overseas Territory — hires under UK terms.
				{ text: 'gibraltar' }
			],
			patterns: [
				// The trailing \\b is load-bearing: as a plain `includes`, ", uk"
				// is a substring of ", ukraine", so every city-qualified Ukrainian
				// job ("Kyiv, Ukraine") was classified as British. Same trap as the
				// US state codes above, and the reason short patterns in this file
				// are anchored rather than substring-matched.
				{ pattern: ',\\s*uk\\b', mode: 'regex' },
				// Northern Ireland is in the UK, but only matched as a bare exact
				// alias — "Belfast, Northern Ireland" fell through to Western
				// Europe's ", ireland". This region is checked first, so naming it
				// here is what settles it.
				{ pattern: 'northern ireland', mode: 'includes' },
				// Country names as substrings. The lookbehinds are not decoration:
				// "New South Wales" is Australian and "New England" is American, and
				// both regions are checked AFTER this one, so an unguarded \\bwales\\b
				// would quietly file Sydney under the UK.
				{
					pattern: '\\b(?:great britain|(?<!new )england|scotland|(?<!new south )wales)\\b',
					mode: 'regex'
				},
				// "UNITED KINGDOM - REMOTE" and "Virtual UK" name the country outright
				// but matched neither the exact alias nor ", uk".
				{ pattern: 'united kingdom', mode: 'includes' },
				{ pattern: 'virtual uk', mode: 'includes' },
				{ pattern: 'gibraltar', mode: 'includes' },
				{ pattern: 'london', mode: 'includes' },
				{ pattern: 'manchester', mode: 'includes' },
				{ pattern: 'birmingham, uk', mode: 'includes' },
				{ pattern: 'edinburgh', mode: 'includes' },
				{ pattern: 'bristol, uk', mode: 'includes' },
				{ pattern: 'cambridge, uk', mode: 'includes' },
				{ pattern: 'oxford, uk', mode: 'includes' },
				{ pattern: 'leeds, uk', mode: 'includes' },
				{ pattern: 'cardiff', mode: 'includes' },
				{ pattern: 'in uk', mode: 'includes' },
				{ pattern: 'newry', mode: 'includes' },
				{ pattern: '^gbr[,;]', mode: 'regex' }
			]
		},
		{
			canonical: 'western_europe',
			label: 'Western Europe',
			aliases: [
				{ text: 'western europe' },
				{ text: 'europe' },
				{ text: 'european union' },
				{ text: 'eu' },
				{ text: 'eea' },
				{ text: 'emea' },
				// Countries
				{ text: 'netherlands' },
				{ text: 'nederland' },
				{ text: 'germany' },
				{ text: 'deutschland' },
				{ text: 'france' },
				{ text: 'belgium' },
				{ text: 'belgië' },
				{ text: 'belgique' },
				{ text: 'austria' },
				{ text: 'österreich' },
				{ text: 'switzerland' },
				{ text: 'schweiz' },
				{ text: 'suisse' },
				{ text: 'ireland' },
				{ text: 'luxembourg' },
				// EU member, euro, free movement — same call as Greece above, which
				// is the closest analogue and already sits here rather than in the
				// Middle East. Geography would say otherwise; this taxonomy splits
				// on labour market, which is why the UK has its own region at all.
				{ text: 'cyprus' },
				{ text: 'malta' },
				{ text: 'denmark' },
				{ text: 'dnk' },
				{ text: 'danmark' },
				{ text: 'sweden' },
				{ text: 'sverige' },
				{ text: 'norway' },
				{ text: 'norge' },
				{ text: 'finland' },
				{ text: 'suomi' },
				{ text: 'iceland' },
				{ text: 'ísland' },
				{ text: 'nordics' },
				{ text: 'scandinavia' },
				{ text: 'spain' },
				{ text: 'españa' },
				{ text: 'portugal' },
				{ text: 'italy' },
				{ text: 'italia' },
				{ text: 'greece' },
				// Multi-country shorthand seen in real postings.
				{ text: 'benelux' },
				// Dutch places that are ONLY ever safe as exact aliases. As
				// `includes` patterns each would be a live bug: "Goes" is an English
				// verb, and "Randstad" is a global staffing agency whose name is in
				// postings for "Randstad — Chicago, IL". Whole-string equality is
				// what makes them harmless. Do not promote these to patterns.
				{ text: 'goes' },
				{ text: 'randstad' },
				// ISO alpha-3. Exact-match only — safe here, unsafe as a substring
				// pattern ("ita" and "che" both sit inside ordinary words).
				{ text: 'che' },
				{ text: 'esp' },
				{ text: 'ita' },
				{ text: 'fra' },
				{ text: 'marsa' }
			],
			patterns: [
				// Dutch provinces and cities
				{ pattern: 'noord-holland', mode: 'includes' },
				{ pattern: 'zuid-holland', mode: 'includes' },
				{ pattern: 'noord-brabant', mode: 'includes' },
				{ pattern: 'gelderland', mode: 'includes' },
				{ pattern: 'limburg', mode: 'includes' },
				{ pattern: 'utrecht', mode: 'includes' },
				{ pattern: 'amsterdam', mode: 'includes' },
				{ pattern: 'rotterdam', mode: 'includes' },
				{ pattern: 'den haag', mode: 'includes' },
				{ pattern: 'eindhoven', mode: 'includes' },
				{ pattern: 'groningen', mode: 'includes' },
				{ pattern: 'haarlem', mode: 'includes' },
				{ pattern: 'leiden', mode: 'includes' },
				{ pattern: 'delft', mode: 'includes' },
				{ pattern: 'hilversum', mode: 'includes' },
				{ pattern: 'amersfoort', mode: 'includes' },
				{ pattern: 'breda', mode: 'includes' },
				{ pattern: 'tilburg', mode: 'includes' },
				{ pattern: 'arnhem', mode: 'includes' },
				{ pattern: 'nijmegen', mode: 'includes' },
				{ pattern: 'enschede', mode: 'includes' },
				// Both seen only as street addresses ("Kampenringweg 45a, Gouda"),
				// which is why the exact alias never fired.
				{ pattern: 'gouda', mode: 'includes' },
				{ pattern: 'den bosch', mode: 'includes' },
				{ pattern: 'hybride werken', mode: 'includes' },
				// More Dutch towns, from locations that were landing unclassified:
				// "Nieuwegein", "Coevorden", "De Rijp". Word-bounded rather than plain
				// substring — "tiel" and "weert" are short enough to appear inside
				// unrelated words, and over-eager substring matching is exactly what
				// put every Dutch job under `us` in the first place.
				{
					pattern:
						'\\b(nieuwegein|driebergen|coevorden|tiel|flevoland|de rijp|venray|drunen|schagen|veldhoven|beverwijk|nootdorp|abcoude|zwijndrecht|hoofddorp|woubrugge|nijkerk|weert|almelo|voorhout|zwolle|capelle aan den ijssel)\\b',
					mode: 'regex'
				},
				// Dutch address format: "<street> <nr>, <4-digit postcode> <city>", or
				// just "<postcode> <city>" — e.g. "2215 Voorhout", "Hanzelaan 95, 8017
				// Zwolle". Anchored to the END of the string, which is what keeps a US
				// street address out: "1200 Main Street, Springfield" has a comma after
				// the number, so [a-z\s]*$ cannot reach the end and it does not match.
				{
					pattern: '(^|,\\s*)[0-9]{4}\\s+[a-z][a-z\\s]*$',
					mode: 'regex'
				},
				// Country names as substrings, not just exact aliases. "Netherlands"
				// alone matched; "Rotterdam, Netherlands" did not, because aliases are
				// compared against the whole string. Long enough to be unambiguous.
				//
				// The second half was added after auditing every alias in this file
				// against "Xyzzy, <country>" and "XYZZY - <COUNTRY>": the countries
				// below matched only in bare form, so a hyphen-separated site code
				// ("SITE - GREECE") or any prefixed form fell through to null. That
				// is the same defect that left "KLANG VALLEY-MY, MALAYSIA"
				// unclassified while plain "Malaysia" worked.
				//
				// `europe` is deliberately absent: it is a substring of "Eastern
				// Europe", and that region is checked AFTER this one.
				{
					pattern:
						'\\b(netherlands|nederland|germany|deutschland|belgium|belgië|denmark|danmark|sweden|norway|finland|ireland|austria|switzerland|portugal|france|italy|italia|greece|spain|españa|iceland|cyprus|malta|sverige|norge|suomi|schweiz|suisse|belgique|nordics|scandinavia|benelux)\\b',
					mode: 'regex'
				},
				// German cities
				{ pattern: 'berlin', mode: 'includes' },
				{ pattern: 'münchen', mode: 'includes' },
				{ pattern: 'munich', mode: 'includes' },
				{ pattern: 'frankfurt', mode: 'includes' },
				{ pattern: 'hamburg', mode: 'includes' },
				{ pattern: 'köln', mode: 'includes' },
				{ pattern: 'cologne', mode: 'includes' },
				{ pattern: 'düsseldorf', mode: 'includes' },
				{ pattern: 'stuttgart', mode: 'includes' },
				// French cities
				{ pattern: 'paris', mode: 'includes' },
				{ pattern: 'lyon', mode: 'includes' },
				{ pattern: 'marseille', mode: 'includes' },
				// Spanish regions and cities
				{ pattern: 'spain', mode: 'includes' },
				{ pattern: 'andalusia', mode: 'includes' },
				{ pattern: 'catalonia', mode: 'includes' },
				{ pattern: 'madrid', mode: 'includes' },
				{ pattern: 'barcelona', mode: 'includes' },
				{ pattern: 'málaga', mode: 'includes' },
				{ pattern: 'malaga', mode: 'includes' },
				{ pattern: 'marbella', mode: 'includes' },
				{ pattern: 'cadiz', mode: 'includes' },
				{ pattern: 'granada', mode: 'includes' },
				{ pattern: 'valencia', mode: 'includes' },
				{ pattern: 'seville', mode: 'includes' },
				{ pattern: 'sevilla', mode: 'includes' },
				{ pattern: 'estepona', mode: 'includes' },
				{ pattern: 'fuengirola', mode: 'includes' },
				{ pattern: 'mijas', mode: 'includes' },
				{ pattern: 'torremolinos', mode: 'includes' },
				{ pattern: 'benalmádena', mode: 'includes' },
				{ pattern: 'benalmadena', mode: 'includes' },
				{ pattern: 'almuñécar', mode: 'includes' },
				{ pattern: 'rota', mode: 'includes' },
				{ pattern: 'san roque', mode: 'includes' },
				{ pattern: 'chiclana', mode: 'includes' },
				{ pattern: 'almería', mode: 'includes' },
				{ pattern: 'almeria', mode: 'includes' },
				// More Dutch locations
				{ pattern: 'zeeland', mode: 'includes' },
				{ pattern: 'north holland', mode: 'includes' },
				{ pattern: 'zuid-holland', mode: 'includes' },
				{ pattern: 'alkmaar', mode: 'includes' },
				{ pattern: 'zaandam', mode: 'includes' },
				{ pattern: 'hoorn', mode: 'includes' },
				{ pattern: 'baarn', mode: 'includes' },
				{ pattern: 'bunnik', mode: 'includes' },
				{ pattern: 'zeist', mode: 'includes' },
				{ pattern: 'veghel', mode: 'includes' },
				{ pattern: 'woerden', mode: 'includes' },
				{ pattern: 'hillegom', mode: 'includes' },
				{ pattern: 'katwijk', mode: 'includes' },
				{ pattern: 'rijnsburg', mode: 'includes' },
				{ pattern: 'velsen', mode: 'includes' },
				{ pattern: 'bunschoten', mode: 'includes' },
				{ pattern: 'breukelen', mode: 'includes' },
				// Nordic, remaining Western European, and additional German/French/
				// Spanish cities.
				//
				// Matched with word boundaries rather than plain `includes`: several
				// of these are short enough to appear inside unrelated place names —
				// "gent" inside "Argentina", "roma" inside "Romania", "nice" inside
				// "Venice", "bern" inside "Bernburg" — which would misclassify them
				// into this region. Same trap as the US state codes above.
				{
					pattern:
						'\\b(?:copenhagen|k(?:ø|o)benhavn|aarhus|odense|stockholm|gothenburg|g(?:ö|o)teborg|malmo|uppsala|oslo|bergen|trondheim|stavanger|helsinki|espoo|tampere|reykjav(?:í|i)k)\\b',
					mode: 'regex'
				},
				{
					pattern:
						'\\b(?:dublin|cork|galway|brussels?|bruxelles|antwerp(?:en)?|ghent|gent|leuven|vienna|wien|graz|salzburg|z(?:ü|u)rich|geneva|gen(?:è|e)ve|basel|bern|lausanne|lisbon|lisboa|braga|milan|milano|rome|roma|turin|torino|bologna|naples|napoli|florence|firenze|athens|thessaloniki|luxembourg)\\b',
					mode: 'regex'
				},
				// "malmö" ends in a non-ASCII letter, and \\b only sees ASCII word
				// chars, so a trailing boundary would never match. Distinctive enough
				// to match plainly.
				{ pattern: 'malmö', mode: 'includes' },
				// Porto (Portugal) — but not Porto Alegre, which is Brazil.
				{ pattern: '\\bporto\\b(?!\\s+alegre)', mode: 'regex' },
				{
					pattern:
						'\\b(?:leipzig|dresden|hannover|n(?:ü|u)rnberg|nuremberg|karlsruhe|mannheim|bremen|essen|dortmund|toulouse|bordeaux|nantes|lille|nice|grenoble|bilbao|zaragoza|palma)\\b',
					mode: 'regex'
				},
				// French communes are overwhelmingly named "X-sur-Y" after the river
				// or coast they sit on, and the scrapers see both the hyphenated
				// form and a space-separated one ("Neuville Sur Oise"). Matching the
				// suffix rather than the town covers the whole family instead of the
				// single commune that happened to turn up in the audit.
				{
					pattern: '\\bsur[\\s-](?:oise|seine|marne|mer|loire|sa(?:ô|o)ne|yvette)\\b',
					mode: 'regex'
				},
				// An Italian street address: "Via <street>, <5-digit CAP>". Requiring
				// the comma and the postal code keeps the English preposition "via"
				// from matching — "via Zoom" is not a place in Lazio.
				{ pattern: '\\bvia\\s[^,]+,\\s*\\d{5}\\b', mode: 'regex' },
				// European meta
				{ pattern: 'european', mode: 'includes' },
				{ pattern: ', netherlands', mode: 'includes' },
				{ pattern: ', germany', mode: 'includes' },
				{ pattern: ', france', mode: 'includes' },
				{ pattern: ', spain', mode: 'includes' },
				{ pattern: ', italy', mode: 'includes' },
				{ pattern: ', belgium', mode: 'includes' },
				{ pattern: ', ireland', mode: 'includes' },
				{ pattern: ', denmark', mode: 'includes' },
				{ pattern: ', sweden', mode: 'includes' },
				{ pattern: ', norway', mode: 'includes' },
				{ pattern: ', finland', mode: 'includes' },
				{ pattern: ', portugal', mode: 'includes' },
				{ pattern: ', austria', mode: 'includes' },
				{ pattern: ', switzerland', mode: 'includes' },
				{ pattern: ', greece', mode: 'includes' },
				{ pattern: ', luxembourg', mode: 'includes' },
				{ pattern: ', iceland', mode: 'includes' },
				// "emea" exists as an alias, but aliases match the whole string only, so
				// "Home based - EMEA" fell through. Same shape as the israel fix below.
				{ pattern: 'emea', mode: 'includes' },
				// More Dutch and German towns. The list above covers the big cities;
				// real postings are full of small ones.
				{ pattern: 'alphen aan den rijn', mode: 'includes' },
				{ pattern: 'amstelveen', mode: 'includes' },
				{ pattern: 'hengelo', mode: 'includes' },
				{ pattern: 'nieuw-vennep', mode: 'includes' },
				{ pattern: 'reeuwijk', mode: 'includes' },
				{ pattern: 'schiphol', mode: 'includes' },
				{ pattern: 'petten', mode: 'includes' },
				{ pattern: 'heidelberg', mode: 'includes' },
				{ pattern: 'binswangen', mode: 'includes' },
				// Continental postcode-first addresses: "92130 Issy-les-Moulineaux",
				// "10115 Berlin". France, Germany, Spain and Italy all write five digits
				// BEFORE the town. The US writes its five digits last ("Boston, MA
				// 02101"), which is why this is anchored to the start — otherwise it
				// would swallow every US address carrying a ZIP.
				{ pattern: '^[0-9]{5}\\s+[a-zà-ÿ]', mode: 'regex' },
				// Dutch towns the audit turned up, including one that arrives as a
				// street address ("Zeeweg 80, Overveen") — `includes` reaches it.
				{ pattern: 'sliedrecht', mode: 'includes' },
				{ pattern: 'meppel', mode: 'includes' },
				{ pattern: 'overveen', mode: 'includes' },
				{ pattern: 'nerja', mode: 'includes' },
				// ISO alpha-3 prefixes, same family as Canada's above.
				{
					pattern: '^(?:fra|nld|deu|esp|ita|bel|prt|che|aut|swe|dnk|nor|fin|irl)[,;]',
					mode: 'regex'
				}
			]
		},
		{
			canonical: 'eastern_europe',
			label: 'Eastern Europe',
			aliases: [
				{ text: 'eastern europe' },
				{ text: 'poland' },
				{ text: 'polska' },
				{ text: 'czech republic' },
				{ text: 'czechia' },
				{ text: 'romania' },
				{ text: 'hungary' },
				{ text: 'bulgaria' },
				{ text: 'croatia' },
				{ text: 'slovakia' },
				{ text: 'slovenia' },
				{ text: 'serbia' },
				{ text: 'ukraine' },
				{ text: 'lithuania' },
				{ text: 'latvia' },
				{ text: 'estonia' },
				// Albania had no coverage at all — not the name, not the code.
				{ text: 'albania' },
				// Exact-only on purpose. Armenia is also a city in Colombia, and
				// Latin America is checked after this region, so a substring pattern
				// would file Armenia, Quindío under Eastern Europe. One observed row
				// does not justify that trade.
				{ text: 'armenia' },
				// ISO alpha-3 codes — exact-match only, see the note in asia_pacific.
				{ text: 'pol' },
				{ text: 'rou' },
				{ text: 'cze' },
				{ text: 'hun' },
				{ text: 'alb' },
				{ text: 'ukr' }
			],
			patterns: [
				// Country names with word boundaries — see the Western Europe
				// equivalent. This subsumes the ", <country>" list further down,
				// which only ever matched a comma-separated form; those are kept
				// because they are strictly narrower and harmless.
				{
					pattern:
						'\\b(poland|polska|czechia|czech republic|romania|hungary|bulgaria|croatia|slovakia|slovenia|serbia|ukraine|lithuania|latvia|estonia|albania)\\b',
					mode: 'regex'
				},
				{ pattern: 'warsaw', mode: 'includes' },
				{ pattern: 'prague', mode: 'includes' },
				{ pattern: 'budapest', mode: 'includes' },
				{ pattern: 'bucharest', mode: 'includes' },
				{ pattern: 'krakow', mode: 'includes' },
				{ pattern: 'kraków', mode: 'includes' },
				{ pattern: 'zagreb', mode: 'includes' },
				{ pattern: 'sofia', mode: 'includes' },
				{ pattern: 'bratislava', mode: 'includes' },
				{ pattern: 'ljubljana', mode: 'includes' },
				{ pattern: 'tallinn', mode: 'includes' },
				{ pattern: 'riga', mode: 'includes' },
				{ pattern: 'vilnius', mode: 'includes' },
				// Polish and Romanian cities seen in the wild, including the
				// all-caps site-code style ("POL - PM - GDANSK", "CRAIOVA (REMOTE)").
				{
					pattern:
						'\\b(gdansk|gdańsk|wroclaw|wrocław|poznan|poznań|lodz|łódź|cluj-napoca|craiova|timisoara|timișoara|targu mures|iasi|brasov)\\b',
					mode: 'regex'
				},
				{ pattern: ', poland', mode: 'includes' },
				{ pattern: ', romania', mode: 'includes' },
				{ pattern: ', hungary', mode: 'includes' },
				{ pattern: ', czech', mode: 'includes' },
				{ pattern: ', croatia', mode: 'includes' },
				{ pattern: ', ukraine', mode: 'includes' },
				{ pattern: ', serbia', mode: 'includes' },
				{ pattern: ', bulgaria', mode: 'includes' },
				// Czech regional forms — "BRNO-ŽIDENICE, SOUTH MORAVIA" names no country.
				{ pattern: 'brno', mode: 'includes' },
				{ pattern: 'moravia', mode: 'includes' },
				{ pattern: '^(?:ukr|pol|rou|bgr|hrv|svk|svn|hun|cze|ltu|lva|est)[,;]', mode: 'regex' }
			]
		},
		{
			canonical: 'middle_east',
			label: 'Middle East',
			aliases: [
				{ text: 'middle east' },
				{ text: 'uae' },
				{ text: 'united arab emirates' },
				{ text: 'saudi arabia' },
				{ text: 'israel' },
				{ text: 'qatar' },
				{ text: 'bahrain' },
				{ text: 'kuwait' },
				{ text: 'oman' },
				{ text: 'jordan' },
				{ text: 'lebanon' },
				{ text: 'turkey' },
				{ text: 'türkiye' },
				// ISO alpha-3. "uae" was already here as the colloquial form, but the
				// actual ISO code for the Emirates is ARE, and that is what the feeds
				// send. Exact-match only, so "are" cannot claim the English verb.
				{ text: 'are' },
				{ text: 'isr' }
			],
			patterns: [
				// Country names with word boundaries — see the Western Europe
				// equivalent. `jordan` and `oman` are deliberately excluded and stay
				// exact-only: "West Jordan" is in Utah, and "oman" sits inside
				// "Romania" and "Oman" is a substring of ordinary words. Both would
				// cost more than they pay.
				{
					pattern:
						'\\b(united arab emirates|saudi arabia|qatar|bahrain|kuwait|lebanon|turkey|türkiye)\\b',
					mode: 'regex'
				},
				{ pattern: 'dubai', mode: 'includes' },
				{ pattern: 'abu dhabi', mode: 'includes' },
				{ pattern: 'riyadh', mode: 'includes' },
				{ pattern: 'tel aviv', mode: 'includes' },
				// "israel" was an alias, and aliases only ever match the WHOLE string —
				// so "Ramat Gan, Israel" and "Israel, Yokneam" both fell through to
				// null despite naming the country outright.
				{ pattern: 'israel', mode: 'includes' },
				{ pattern: 'ramat gan', mode: 'includes' },
				{ pattern: 'istanbul', mode: 'includes' },
				{ pattern: 'doha', mode: 'includes' },
				{ pattern: 'ankara', mode: 'includes' },
				{ pattern: 'jerusalem', mode: 'includes' }
			]
		},
		{
			canonical: 'asia_pacific',
			label: 'Asia Pacific',
			aliases: [
				{ text: 'asia pacific' },
				{ text: 'apac' },
				{ text: 'asia' },
				{ text: 'india' },
				{ text: 'china' },
				{ text: 'japan' },
				{ text: 'south korea' },
				{ text: 'korea' },
				{ text: 'singapore' },
				{ text: 'australia' },
				{ text: 'new zealand' },
				{ text: 'taiwan' },
				{ text: 'malaysia' },
				{ text: 'indonesia' },
				{ text: 'philippines' },
				{ text: 'vietnam' },
				{ text: 'thailand' },
				{ text: 'pakistan' },
				{ text: 'bangladesh' },
				// ISO alpha-3 codes. Aliases are exact-match only, which is what makes
				// these safe to add here and NOT as substring patterns — a bare "AUS"
				// or "IND" field classifies, while "ind" inside a word cannot.
				{ text: 'aus' },
				{ text: 'ind' },
				{ text: 'pak' },
				{ text: 'twn' },
				{ text: 'sgp' },
				{ text: 'phl' },
				{ text: 'idn' },
				{ text: 'hkg' },
				{ text: 'hong kong' },
				{ text: 'jpn' },
				{ text: 'chn' }
			],
			patterns: [
				// Country names with word boundaries — see the Western Europe
				// equivalent. The boundaries matter more here than anywhere: \\bindia\\b
				// must not claim "Indianapolis", and \\bchina\\b must not claim
				// "Chinatown". `asia` and `korea` stay exact-only, the first because
				// it sits inside "Eurasia"/"Australasia" and the second because
				// "South Korea" is already covered by the whole-string alias.
				{
					pattern:
						'\\b(india|china|japan|taiwan|malaysia|indonesia|philippines|vietnam|thailand|pakistan|bangladesh|new zealand|south korea)\\b',
					mode: 'regex'
				},
				{ pattern: 'taipei', mode: 'includes' },
				{ pattern: 'bengaluru', mode: 'includes' },
				{ pattern: 'bangalore', mode: 'includes' },
				{ pattern: 'mumbai', mode: 'includes' },
				{ pattern: 'hyderabad', mode: 'includes' },
				{ pattern: 'delhi', mode: 'includes' },
				{ pattern: 'gurugram', mode: 'includes' },
				{ pattern: 'pune', mode: 'includes' },
				{ pattern: 'chennai', mode: 'includes' },
				{ pattern: 'tokyo', mode: 'includes' },
				{ pattern: 'sydney', mode: 'includes' },
				{ pattern: 'melbourne', mode: 'includes' },
				{ pattern: 'singapore', mode: 'includes' },
				{ pattern: 'australia', mode: 'includes' },
				{ pattern: ', india', mode: 'includes' },
				{ pattern: ', japan', mode: 'includes' },
				{ pattern: ', australia', mode: 'includes' },
				{ pattern: ', china', mode: 'includes' },
				// More of the region's hubs.
				{ pattern: 'hong kong', mode: 'includes' },
				{ pattern: 'seoul', mode: 'includes' },
				{ pattern: 'bangkok', mode: 'includes' },
				{ pattern: 'ho chi minh', mode: 'includes' },
				{ pattern: 'manila', mode: 'includes' },
				{ pattern: 'jakarta', mode: 'includes' },
				{ pattern: 'jaipur', mode: 'includes' },
				{ pattern: 'coimbatore', mode: 'includes' },
				{ pattern: 'hsinchu', mode: 'includes' },
				// Country names that were aliases only, so anything with a suffix
				// ("Indonesia - Remote", "Taiwan, Hsinchu") fell through to null.
				{ pattern: 'indonesia', mode: 'includes' },
				{ pattern: 'philippines', mode: 'includes' },
				{ pattern: 'vietnam', mode: 'includes' },
				{ pattern: 'south korea', mode: 'includes' },
				{ pattern: 'taiwan', mode: 'includes' },
				{ pattern: 'south east asia', mode: 'includes' },
				// ", china" only catches the country when it TRAILS. Multi-site
				// postings lead with it — "China, Beijing; China, Shanghai" names it
				// twice and still classified as nothing.
				{ pattern: 'china', mode: 'includes' },
				// "IND - Coimbatore (708)" leads with the ISO code. Word-bounded so it
				// cannot fire inside "index" or "individual".
				{ pattern: '^ind\\b', mode: 'regex' },
				{ pattern: 'alice springs', mode: 'includes' },
				{ pattern: 'fulham gardens', mode: 'includes' },
				{ pattern: 'cammeray', mode: 'includes' },
				{ pattern: 'carina heights', mode: 'includes' },
				{ pattern: 'parramatta', mode: 'includes' },
				{ pattern: 'bunbury', mode: 'includes' },
				{ pattern: 'kazakhstan', mode: 'includes' },
				{ pattern: '^(?:jpn|chn|aus|nzl|ind|sgp|kor|idn|phl|tha|vnm|mys)[,;]', mode: 'regex' }
			]
		},
		{
			canonical: 'latin_america',
			label: 'Latin America',
			aliases: [
				{ text: 'latin america' },
				{ text: 'latam' },
				{ text: 'brazil' },
				{ text: 'brasil' },
				{ text: 'mexico' },
				{ text: 'méxico' },
				{ text: 'argentina' },
				{ text: 'colombia' },
				{ text: 'chile' },
				{ text: 'peru' },
				{ text: 'perú' },
				{ text: 'costa rica' },
				{ text: 'uruguay' },
				// ISO alpha-3, exact-match only.
				{ text: 'per' },
				{ text: 'bra' },
				{ text: 'mex' },
				// The qualified form only. Bare "Jamaica" is left unclassified because
				// it is also a neighbourhood in Queens, and the string cannot say which.
				{ text: 'jamaica, kingston' }
			],
			patterns: [
				// Country names with word boundaries — see the Western Europe
				// equivalent. The lookbehind on `mexico` is the important part: New
				// Mexico is a US state, and while "Albuquerque, NM" is caught earlier
				// by the state-code rule, the spelled-out form would land here.
				// `peru` stays exact-only — it sits inside "Perugia", in Italy.
				{
					pattern:
						'\\b(brazil|brasil|(?<!new )m(e|é)xico|argentina|colombia|chile|costa rica|uruguay)\\b',
					mode: 'regex'
				},
				{ pattern: 'são paulo', mode: 'includes' },
				{ pattern: 'sao paulo', mode: 'includes' },
				{ pattern: 'buenos aires', mode: 'includes' },
				{ pattern: 'mexico city', mode: 'includes' },
				{ pattern: 'bogotá', mode: 'includes' },
				{ pattern: 'bogota', mode: 'includes' },
				{ pattern: 'santiago', mode: 'includes' },
				{ pattern: 'lima', mode: 'includes' },
				{ pattern: ', brazil', mode: 'includes' },
				{ pattern: ', mexico', mode: 'includes' },
				{ pattern: ', argentina', mode: 'includes' },
				{ pattern: ', colombia', mode: 'includes' },
				{ pattern: 'rio de janeiro', mode: 'includes' },
				// Country names as substrings: "Brazil - Remote", "Brazil; Mexico".
				{ pattern: 'brazil', mode: 'includes' },
				// "Remote (LATAM, excluding Brazil…)" — the region shorthand, which
				// existed as an alias but never as a substring.
				{ pattern: 'latam', mode: 'includes' },
				{ pattern: 'montevideo', mode: 'includes' }
			]
		},
		{
			canonical: 'africa',
			label: 'Africa',
			aliases: [
				{ text: 'africa' },
				{ text: 'south africa' },
				{ text: 'nigeria' },
				{ text: 'kenya' },
				{ text: 'egypt' },
				{ text: 'ghana' },
				{ text: 'ethiopia' },
				{ text: 'tanzania' },
				{ text: 'morocco' },
				{ text: 'uganda' },
				// ISO alpha-3, exact-match only.
				{ text: 'ken' }
			],
			patterns: [
				// Country names with word boundaries — see the Western Europe
				// equivalent. Bare `africa` is excluded on purpose: it is a substring
				// of "South Africa" (fine) but the alias already covers the whole
				// string, and a loose pattern would also claim "Africa" inside
				// company names like "Bank of Africa Europe".
				{
					pattern:
						'\\b(south africa|nigeria|kenya|egypt|ghana|ethiopia|tanzania|morocco|uganda)\\b',
					mode: 'regex'
				},
				{ pattern: 'cape town', mode: 'includes' },
				{ pattern: 'johannesburg', mode: 'includes' },
				{ pattern: 'lagos', mode: 'includes' },
				{ pattern: 'nairobi', mode: 'includes' },
				{ pattern: 'cairo', mode: 'includes' },
				{ pattern: 'accra', mode: 'includes' },
				{ pattern: ', south africa', mode: 'includes' },
				{ pattern: ', nigeria', mode: 'includes' },
				{ pattern: ', kenya', mode: 'includes' },
				{ pattern: ', egypt', mode: 'includes' },
				{ pattern: 'uganda', mode: 'includes' },
				{ pattern: 'algeria', mode: 'includes' },
				{ pattern: 'lusaka', mode: 'includes' },
				{ pattern: 'djibouti', mode: 'includes' }
			]
		}
	]
};
