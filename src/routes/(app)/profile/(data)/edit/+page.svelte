<script lang="ts">
	import type { PageData } from './$types';
	import { untrack } from 'svelte';
	import { armOn } from '#lib/actions/arm-on.ts';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faEnvelope,
		faGlobe,
		faMapMarkerAlt,
		faPhone,
		faUser
	} from '@fortawesome/free-solid-svg-icons';
	import { faGithub, faLinkedin } from '@fortawesome/free-brands-svg-icons';
	import SectionHeader from '../../components/SectionHeader.svelte';
	import Card from '../../../components/Card.svelte';
	import MediaUpload from '#lib/components/MediaUpload.svelte';
	import { autoSaveField, recordsEqual } from '#lib/components/auto-save.svelte.ts';
	import AutoSaveIndicator from '#lib/components/AutoSaveIndicator.svelte';
	import FieldHistory from '#lib/components/FieldHistory.svelte';
	import TranslatableField from '#lib/components/TranslatableField.svelte';
	import CountrySelect from '../../../jobs/components/CountrySelect.svelte';
	import PlacePicker from '#lib/components/PlacePicker.svelte';
	import type { Place } from '#lib/data/places.ts';
	import { getProfilePhotoUrl } from '#lib/utils/profile-photo-url.ts';
	import { fieldHistory } from '#lib/stores/field-history.svelte.ts';
	import { asOtherProfiles, type OtherProfile } from '#lib/other-profiles.ts';
	import { patchProfile, saveProfileFields, textsOf } from '../profile-card.ts';
	import OtherProfiles from './OtherProfiles.svelte';

	let { data }: { data: PageData } = $props();

	const profile = $derived(data.profile);

	// Every card below starts from the profile as it was at mount and owns its
	// values from then on: each saves itself. A change made anywhere else mounts
	// the page again, once a card's `follow` says `data` holds something it has
	// not saved, rather than leaving the old text for the next save to put back.
	const loaded = untrack(() => data.profile);
	let photoUrl = $state(getProfilePhotoUrl(loaded));

	const PERSONAL = ['name'] as const;
	const CONTACT = [
		'email_address',
		'phone_number',
		'location',
		'location_url',
		'location_timezone',
		'country_code',
		'personal_website'
	] as const;
	const SOCIAL = ['linkedin_profile', 'github_profile'] as const;

	// Form values - Personal Information
	const loadedPersonal = textsOf(PERSONAL, loaded);
	let name = $state(loadedPersonal.name);

	// Form values - Contact Information
	const loadedContact = textsOf(CONTACT, loaded);
	let email_address = $state(loadedContact.email_address);
	let phone_number = $state(loadedContact.phone_number);
	let location = $state(loadedContact.location);
	let location_url = $state(loadedContact.location_url);
	let location_timezone = $state(loadedContact.location_timezone);
	let country_code = $state(loadedContact.country_code);
	let personal_website = $state(loadedContact.personal_website);

	// Form values - Social Profiles
	const loadedSocial = textsOf(SOCIAL, loaded);
	let linkedin_profile = $state(loadedSocial.linkedin_profile);
	let github_profile = $state(loadedSocial.github_profile);

	const saveSection = (fields: Record<string, string>, prev: Record<string, string>) =>
		saveProfileFields(profile.id, fields, prev);

	const saved = () => fieldHistory.saved('profile', profile.id);

	// Enable a card's auto-save only once the user actually interacts with it.
	// A dev full-reload or browser autofill can repopulate the bound inputs with
	// no keystroke behind them; without this the debounced save would persist
	// those values (it once overwrote the location with a skill name). pointer,
	// key and input events all bubble here and none of them fire on restore.
	// One auto-saved field per card rather than one per input: each card already
	// PATCHes its fields as a group, and 15 separate indicator pills in a dense
	// two-column grid would be unreadable. Undo therefore reverts the card's last
	// burst of edits, not a single input.
	const personalInfoField = autoSaveField<Record<string, string>>({
		armOnInteraction: true,
		initial: { ...loadedPersonal },
		follow: () => textsOf(PERSONAL, data.profile),
		save: saveSection,
		onSaved: (v) => {
			saved();
			name = v.name;
		},
		equal: recordsEqual,
		debounceMs: 700
	});
	$effect(() => personalInfoField.set({ name }));

	const contactField = autoSaveField<Record<string, string>>({
		armOnInteraction: true,
		initial: { ...loadedContact },
		follow: () => textsOf(CONTACT, data.profile),
		save: saveSection,
		onSaved: (v) => {
			saved();
			email_address = v.email_address;
			phone_number = v.phone_number;
			location = v.location;
			location_url = v.location_url;
			location_timezone = v.location_timezone;
			country_code = v.country_code;
			personal_website = v.personal_website;
		},
		equal: recordsEqual,
		debounceMs: 700
	});
	$effect(() =>
		contactField.set({
			email_address,
			phone_number,
			location,
			location_url,
			location_timezone,
			country_code,
			personal_website
		})
	);

	// Where the applicant lives, picked from the gazetteer: what the job picks and
	// the matcher read. A pick fills the printed Location and the Country unless
	// the user wrote a Location of their own (their text wins, as with every
	// printed field): one that is empty, or still the last pick's label.
	const placeOf = (p: PageData['profile']) => (p?.place as Place | null) ?? null;
	let place = $state<Place | null>(placeOf(loaded));
	const placeField = autoSaveField<Place | null>({
		armOnInteraction: true,
		initial: placeOf(loaded),
		follow: () => placeOf(data.profile),
		save: (v) => patchProfile(profile.id, { place: v }),
		onSaved: (v) => (place = v),
		equal: (a, b) => (a?.id ?? null) === (b?.id ?? null)
	});
	$effect(() => placeField.set(place));
	let pickedLabel = untrack(() => place?.label ?? '');

	function onPlacePicked(picked: Place | null) {
		if (picked) {
			if (!location.trim() || location === pickedLabel) location = picked.label;
			if (picked.country) country_code = picked.country;
		}
		pickedLabel = picked?.label ?? '';
	}

	const socialField = autoSaveField<Record<string, string>>({
		armOnInteraction: true,
		initial: { ...loadedSocial },
		follow: () => textsOf(SOCIAL, data.profile),
		save: saveSection,
		onSaved: (v) => {
			saved();
			linkedin_profile = v.linkedin_profile;
			github_profile = v.github_profile;
		},
		equal: recordsEqual,
		debounceMs: 700
	});
	$effect(() => socialField.set({ linkedin_profile, github_profile }));

	// Profiles on any other site: a list, saved whole.
	const othersOf = (p: PageData['profile']) => asOtherProfiles(p?.other_profiles);
	const sameList = (a: OtherProfile[], b: OtherProfile[]) =>
		JSON.stringify(a) === JSON.stringify(b);
	let otherProfiles = $state<ReturnType<typeof OtherProfiles>>();
	const otherField = autoSaveField<OtherProfile[]>({
		initial: othersOf(loaded),
		follow: () => othersOf(data.profile),
		save: (v) => patchProfile(profile.id, { other_profiles: v }),
		onSaved: (v) => {
			// An older save landing under newer typing is not something to show.
			if (sameList(v, otherField.value)) otherProfiles?.show(v);
		},
		equal: sameList,
		debounceMs: 700
	});
</script>

<svelte:head>
	<title>Basic Info - Profile - Smart Job Seeker</title>
</svelte:head>

<div class="space-y-6">
	<SectionHeader title="Basic Info" icon={faUser} />

	<!-- Name and photo -->
	<Card padding="lg">
		<h2 class="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--dash-text)]">
			<FontAwesomeIcon icon={faUser} class="h-5 w-5 text-[var(--dash-primary)]" />
			Personal Information
		</h2>

		<div class="grid grid-cols-1 gap-6 md:grid-cols-2 md:gap-4">
			<div class="group/field" use:armOn={personalInfoField.arm}>
				<div class="mb-1 flex items-center justify-between gap-2">
					<label for="name" class="block text-sm font-medium text-[var(--dash-text)]">
						Full Name <span class="text-[var(--dash-error)]">*</span>
					</label>
					<FieldHistory
						entity="profile"
						id={profile.id}
						field="name"
						label="Full Name"
						onrestore={(v) => (name = v)}
					/>
				</div>
				<input
					type="text"
					id="name"
					bind:value={name}
					autocomplete="off"
					required
					class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
				/>
				<div class="mt-2 flex justify-end">
					<AutoSaveIndicator field={personalInfoField} />
				</div>
			</div>

			<MediaUpload
				entityType="profile"
				entityId={profile.id}
				field="photo"
				currentUrl={photoUrl}
				label="Profile Photo"
				onUpload={(url) => (photoUrl = url)}
				onDelete={() => (photoUrl = null)}
			/>
		</div>
	</Card>

	<!-- Contact Information -->
	<Card padding="lg">
		<h2 class="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--dash-text)]">
			<FontAwesomeIcon icon={faEnvelope} class="h-5 w-5 text-[var(--dash-primary)]" />
			Contact Information
		</h2>

		<div
			class="grid grid-cols-1 gap-4 md:grid-cols-2"
			use:armOn={() => {
				contactField.arm();
				placeField.arm();
			}}
		>
			<div class="group/field">
				<div class="mb-1 flex items-center justify-between gap-2">
					<label for="email_address" class="block text-sm font-medium text-[var(--dash-text)]">
						<FontAwesomeIcon
							icon={faEnvelope}
							class="mr-1 h-4 w-4 text-[var(--dash-text-secondary)]"
						/>
						Email Address
					</label>
					<FieldHistory
						entity="profile"
						id={profile.id}
						field="email_address"
						label="Email Address"
						onrestore={(v) => (email_address = v)}
					/>
				</div>
				<input
					type="email"
					id="email_address"
					bind:value={email_address}
					autocomplete="off"
					placeholder="you@example.com"
					class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
				/>
			</div>

			<div class="group/field">
				<div class="mb-1 flex items-center justify-between gap-2">
					<label for="phone_number" class="block text-sm font-medium text-[var(--dash-text)]">
						<FontAwesomeIcon
							icon={faPhone}
							class="mr-1 h-4 w-4 text-[var(--dash-text-secondary)]"
						/>
						Phone Number
					</label>
					<FieldHistory
						entity="profile"
						id={profile.id}
						field="phone_number"
						label="Phone Number"
						onrestore={(v) => (phone_number = v)}
					/>
				</div>
				<input
					type="tel"
					id="phone_number"
					bind:value={phone_number}
					autocomplete="off"
					placeholder="+1 (555) 000-0000"
					class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
				/>
			</div>

			<div>
				<TranslatableField
					entity="profile"
					id={profile.id}
					field="location"
					history
					autocomplete="off"
					label="Location"
					bind:value={location}
					placeholder="Amsterdam, Netherlands"
				/>
			</div>

			<div>
				<label for="place" class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
					<FontAwesomeIcon
						icon={faMapMarkerAlt}
						class="mr-1 h-4 w-4 text-[var(--dash-text-secondary)]"
					/>
					Where you live
				</label>
				<PlacePicker
					id="place"
					bind:value={place}
					onpick={onPlacePicked}
					placeholder="Search your city..."
				/>
				<p class="mt-1 text-xs text-[var(--dash-text-secondary)]">
					What job matching reads. Picking one fills Location and Country; your resume prints
					Location, so you can still word it your own way.
				</p>
				{#if placeField.status !== 'idle' || placeField.canUndo}
					<div class="mt-1"><AutoSaveIndicator field={placeField} /></div>
				{/if}
			</div>

			<div class="group/field">
				<div class="mb-1 flex items-center justify-between gap-2">
					<label for="location_url" class="block text-sm font-medium text-[var(--dash-text)]">
						<FontAwesomeIcon
							icon={faMapMarkerAlt}
							class="mr-1 h-4 w-4 text-[var(--dash-text-secondary)]"
						/>
						Location URL
					</label>
					<FieldHistory
						entity="profile"
						id={profile.id}
						field="location_url"
						label="Location URL"
						onrestore={(v) => (location_url = v)}
					/>
				</div>
				<input
					type="url"
					id="location_url"
					bind:value={location_url}
					autocomplete="off"
					placeholder="https://maps.google.com/?q=Amsterdam"
					class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
				/>
				<p class="mt-1 text-xs text-[var(--dash-text-secondary)]">
					Optional link wrapped around the location on your resume (e.g. Google Maps).
				</p>
			</div>

			<div class="group/field">
				<div class="mb-1 flex items-center justify-between gap-2">
					<label for="location_timezone" class="block text-sm font-medium text-[var(--dash-text)]">
						<FontAwesomeIcon
							icon={faMapMarkerAlt}
							class="mr-1 h-4 w-4 text-[var(--dash-text-secondary)]"
						/>
						Timezone
					</label>
					<FieldHistory
						entity="profile"
						id={profile.id}
						field="location_timezone"
						label="Timezone"
						onrestore={(v) => (location_timezone = v)}
					/>
				</div>
				<input
					type="text"
					id="location_timezone"
					bind:value={location_timezone}
					autocomplete="off"
					placeholder="CET (UTC+1)"
					class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
				/>
			</div>

			<div>
				<label for="country_code" class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
					<FontAwesomeIcon
						icon={faMapMarkerAlt}
						class="mr-1 h-4 w-4 text-[var(--dash-text-secondary)]"
					/>
					Country
				</label>
				<CountrySelect
					id="country_code"
					bind:value={country_code}
					placeholder="Select country..."
				/>
			</div>

			<div class="group/field">
				<div class="mb-1 flex items-center justify-between gap-2">
					<label for="personal_website" class="block text-sm font-medium text-[var(--dash-text)]">
						<FontAwesomeIcon
							icon={faGlobe}
							class="mr-1 h-4 w-4 text-[var(--dash-text-secondary)]"
						/>
						Personal Website
					</label>
					<FieldHistory
						entity="profile"
						id={profile.id}
						field="personal_website"
						label="Personal Website"
						onrestore={(v) => (personal_website = v)}
					/>
				</div>
				<input
					type="url"
					id="personal_website"
					bind:value={personal_website}
					autocomplete="off"
					placeholder="https://yourwebsite.com"
					class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
				/>
			</div>
		</div>

		<div class="mt-4 flex justify-end">
			<AutoSaveIndicator field={contactField} />
		</div>
	</Card>

	<!-- Social Profiles -->
	<Card padding="lg">
		<h2 class="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--dash-text)]">
			<FontAwesomeIcon icon={faGlobe} class="h-5 w-5 text-[var(--dash-primary)]" />
			Social Profiles
		</h2>

		<div class="grid grid-cols-1 gap-4 md:grid-cols-2" use:armOn={socialField.arm}>
			<div class="group/field">
				<div class="mb-1 flex items-center justify-between gap-2">
					<label for="linkedin_profile" class="block text-sm font-medium text-[var(--dash-text)]">
						<FontAwesomeIcon icon={faLinkedin} class="mr-1 h-4 w-4 text-[#0A66C2]" />
						LinkedIn
					</label>
					<FieldHistory
						entity="profile"
						id={profile.id}
						field="linkedin_profile"
						label="LinkedIn"
						onrestore={(v) => (linkedin_profile = v)}
					/>
				</div>
				<input
					type="url"
					id="linkedin_profile"
					bind:value={linkedin_profile}
					autocomplete="off"
					placeholder="https://linkedin.com/in/yourprofile"
					class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
				/>
			</div>

			<div class="group/field">
				<div class="mb-1 flex items-center justify-between gap-2">
					<label for="github_profile" class="block text-sm font-medium text-[var(--dash-text)]">
						<FontAwesomeIcon icon={faGithub} class="mr-1 h-4 w-4 text-[var(--dash-text)]" />
						GitHub
					</label>
					<FieldHistory
						entity="profile"
						id={profile.id}
						field="github_profile"
						label="GitHub"
						onrestore={(v) => (github_profile = v)}
					/>
				</div>
				<input
					type="url"
					id="github_profile"
					bind:value={github_profile}
					autocomplete="off"
					placeholder="https://github.com/yourusername"
					class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
				/>
			</div>
		</div>

		<div class="mt-4 flex justify-end">
			<AutoSaveIndicator field={socialField} />
		</div>

		<h3 class="mb-3 text-sm font-medium text-[var(--dash-text)]">Other profiles</h3>
		<OtherProfiles
			bind:this={otherProfiles}
			initial={othersOf(loaded)}
			onchange={(value) => value && otherField.set(value)}
		/>
		<div class="mt-4 flex justify-end">
			<AutoSaveIndicator field={otherField} />
		</div>
	</Card>
</div>
