<script lang="ts">
	// Form Controls: checkbox, radio group, toggle switch and filter tabs.
	import { faEnvelope, faLayerGroup, faQuestionCircle } from '@fortawesome/free-solid-svg-icons';
	import Card from '../../../components/Card.svelte';
	import Checkbox from '../../../components/Checkbox.svelte';
	import FilterTabs from '../../../components/FilterTabs.svelte';
	import RadioGroup from '../../../components/RadioGroup.svelte';
	import ToggleSwitch from '../../../components/ToggleSwitch.svelte';

	// Checkbox demo
	let checkboxA = $state(true);
	let checkboxB = $state(false);
	let checkboxC = $state(true);

	// RadioGroup demo
	let radioValue = $state('hybrid');
	const radioOptions = [
		{ value: 'remote', label: 'Remote' },
		{ value: 'hybrid', label: 'Hybrid' },
		{ value: 'onsite', label: 'On-site' }
	];

	// ToggleSwitch demo
	let toggleBasic = $state(false);
	let toggleWithLabel = $state(true);
	let toggleDisabled = $state(false);

	// FilterTabs demo
	let filterValue = $state('all');
	const filterOptions = [
		{ value: 'all', label: 'All', icon: faLayerGroup },
		{ value: 'letters', label: 'Letters', icon: faEnvelope },
		{ value: 'questions', label: 'Questions', icon: faQuestionCircle }
	];

	let filterValueNoIcons = $state('active');
	const filterOptionsNoIcons = [
		{ value: 'active', label: 'Active' },
		{ value: 'archived', label: 'Archived' }
	];
</script>

<section>
	<h2 class="mb-3 text-lg font-semibold text-[var(--dash-text)]">Form Controls</h2>
	<div class="space-y-3">
		<!-- Checkbox -->
		<Card padding="responsive">
			<h3 class="mb-1 text-sm font-medium text-[var(--dash-text)]">Checkbox</h3>
			<p class="mb-4 text-xs text-[var(--dash-text-secondary)]">
				Standard checkbox with label. Use for multi-select options and toggleable settings. Value is
				bindable.
			</p>

			<div class="space-y-5">
				<div>
					<p class="mb-2 text-xs font-medium text-[var(--dash-text-secondary)]">Inline group</p>
					<div class="flex flex-wrap gap-x-4 gap-y-2">
						<Checkbox bind:checked={checkboxA} label="Remote" />
						<Checkbox bind:checked={checkboxB} label="Hybrid" />
						<Checkbox bind:checked={checkboxC} label="On-site" />
					</div>
					<p class="mt-2 text-xs text-[var(--dash-text-muted)]">
						Selected: {[checkboxA && 'Remote', checkboxB && 'Hybrid', checkboxC && 'On-site']
							.filter(Boolean)
							.join(', ') || 'none'}
					</p>
				</div>

				<div>
					<p class="mb-2 text-xs font-medium text-[var(--dash-text-secondary)]">Usage</p>
					<pre
						class="overflow-x-auto rounded-md border border-[var(--dash-border)] bg-[var(--dash-bg)] p-3 text-xs"><code
							>{`<Checkbox bind:checked={value} label="Option" />`}</code
						></pre>
				</div>
			</div>
		</Card>

		<!-- RadioGroup -->
		<Card padding="responsive">
			<h3 class="mb-1 text-sm font-medium text-[var(--dash-text)]">RadioGroup</h3>
			<p class="mb-4 text-xs text-[var(--dash-text-secondary)]">
				Single-select radio buttons. Use for mutually exclusive choices. Value is bindable.
			</p>

			<div class="space-y-5">
				<div>
					<p class="mb-2 text-xs font-medium text-[var(--dash-text-secondary)]">Default</p>
					<RadioGroup options={radioOptions} bind:value={radioValue} />
					<p class="mt-2 text-xs text-[var(--dash-text-muted)]">Selected: {radioValue}</p>
				</div>

				<div>
					<p class="mb-2 text-xs font-medium text-[var(--dash-text-secondary)]">Usage</p>
					<pre
						class="overflow-x-auto rounded-md border border-[var(--dash-border)] bg-[var(--dash-bg)] p-3 text-xs"><code
							>{`<RadioGroup
  options={[
    { value: "remote", label: "Remote" },
    { value: "hybrid", label: "Hybrid" },
    { value: "onsite", label: "On-site" },
  ]}
  bind:value={selected}
/>`}</code
						></pre>
				</div>
			</div>
		</Card>

		<!-- ToggleSwitch -->
		<Card padding="responsive">
			<h3 class="mb-1 text-sm font-medium text-[var(--dash-text)]">ToggleSwitch</h3>
			<p class="mb-4 text-xs text-[var(--dash-text-secondary)]">
				On/off toggle. Supports label, description, and disabled state. Value is bindable.
			</p>

			<div class="space-y-5">
				<div>
					<p class="mb-2 text-xs font-medium text-[var(--dash-text-secondary)]">Basic</p>
					<ToggleSwitch bind:checked={toggleBasic} />
					<p class="mt-2 text-xs text-[var(--dash-text-muted)]">Checked: {toggleBasic}</p>
				</div>

				<div>
					<p class="mb-2 text-xs font-medium text-[var(--dash-text-secondary)]">
						With label and description
					</p>
					<ToggleSwitch
						bind:checked={toggleWithLabel}
						label="Enable feature"
						description="This enables an optional feature that does something useful"
					/>
				</div>

				<div>
					<p class="mb-2 text-xs font-medium text-[var(--dash-text-secondary)]">Disabled</p>
					<ToggleSwitch bind:checked={toggleDisabled} label="Unavailable option" disabled />
				</div>

				<div>
					<p class="mb-2 text-xs font-medium text-[var(--dash-text-secondary)]">Usage</p>
					<pre
						class="overflow-x-auto rounded-md border border-[var(--dash-border)] bg-[var(--dash-bg)] p-3 text-xs"><code
							>{`<ToggleSwitch
  bind:checked={enabled}
  label="Enable feature"
  description="Optional description text"
/>`}</code
						></pre>
				</div>
			</div>
		</Card>

		<!-- FilterTabs -->
		<Card padding="responsive">
			<h3 class="mb-1 text-sm font-medium text-[var(--dash-text)]">FilterTabs</h3>
			<p class="mb-4 text-xs text-[var(--dash-text-secondary)]">
				Single-select tabs for filtering or choosing between options. Icons are optional.
			</p>

			<div class="space-y-5">
				<div>
					<p class="mb-2 text-xs font-medium text-[var(--dash-text-secondary)]">With icons</p>
					<FilterTabs
						filters={filterOptions}
						value={filterValue}
						onchange={(v) => (filterValue = v)}
					/>
					<p class="mt-2 text-xs text-[var(--dash-text-muted)]">Selected: {filterValue}</p>
				</div>

				<div>
					<p class="mb-2 text-xs font-medium text-[var(--dash-text-secondary)]">Without icons</p>
					<FilterTabs
						filters={filterOptionsNoIcons}
						value={filterValueNoIcons}
						onchange={(v) => (filterValueNoIcons = v)}
					/>
					<p class="mt-2 text-xs text-[var(--dash-text-muted)]">Selected: {filterValueNoIcons}</p>
				</div>

				<div>
					<p class="mb-2 text-xs font-medium text-[var(--dash-text-secondary)]">Usage</p>
					<pre
						class="overflow-x-auto rounded-md border border-[var(--dash-border)] bg-[var(--dash-bg)] p-3 text-xs"><code
							>{`<FilterTabs
  filters={[
    { value: "all", label: "All", icon: faLayerGroup },
    { value: "letters", label: "Letters", icon: faEnvelope },
    { value: "questions", label: "Questions", icon: faQuestionCircle },
  ]}
  value={currentType}
  onchange={(v) => (currentType = v)}
/>`}</code
						></pre>
				</div>
			</div>
		</Card>
	</div>
</section>
