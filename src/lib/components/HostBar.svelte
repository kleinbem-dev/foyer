<script lang="ts">
	import StatusDot from '@kleinbem/web-config/components/StatusDot';
	import type { HealthStatus, HostInfo } from '../types';

	let {
		hosts,
		counts = {},
		health = {},
		selectedHost = $bindable<string | null>(null),
		detailed = $bindable(false)
	}: {
		hosts: HostInfo[];
		counts?: Record<string, number>;
		/** Worst health among each host's checked services; hosts without checks are absent. */
		health?: Record<string, HealthStatus>;
		selectedHost?: string | null;
		/** Cards with role, architecture and IP instead of one row of chips. */
		detailed?: boolean;
	} = $props();

	function setDetailed(next: boolean) {
		detailed = next;
		try {
			localStorage.setItem('foyer-host-details', next ? '1' : '0');
		} catch {}
	}

	let copiedHost = $state<string | null>(null);
	let copyTimer: ReturnType<typeof setTimeout> | null = null;

	$effect(() => {
		return () => {
			if (copyTimer) clearTimeout(copyTimer);
		};
	});

	async function copyIp(ip: string, hostId: string) {
		try {
			await navigator.clipboard.writeText(ip);
			copiedHost = hostId;
			if (copyTimer) clearTimeout(copyTimer);
			copyTimer = setTimeout(() => {
				copiedHost = null;
				copyTimer = null;
			}, 1500);
		} catch {}
	}

	function formatArch(arch: string): string {
		const lower = arch.toLowerCase();
		if (lower.includes('aarch64') || lower.includes('arm')) return 'ARM';
		if (lower.includes('x86_64') || lower.includes('amd64')) return 'x86';
		return arch;
	}
</script>

{#if hosts.length > 0}
	<section aria-label="Hosts" class="p-3.5 rounded-2xl glass-panel shadow-2xs">
		<div class="flex items-center justify-between mb-2.5 px-1">
			<div class="flex items-center gap-2">
				<span class="text-xs font-semibold text-heading">Hosts</span>
				<span class="text-[10px] font-mono px-1.5 py-0.5 rounded bg-surface-high text-fg">
					{hosts.length} {hosts.length === 1 ? 'node' : 'nodes'}
				</span>
			</div>
			<div class="flex items-center gap-3">
				<span class="text-[11px] text-muted font-mono hidden sm:inline">
					Click node to filter{detailed && hosts.some((h) => h.ip) ? ' · click IP to copy' : ''}
				</span>
				<button
					type="button"
					aria-expanded={detailed}
					onclick={() => setDetailed(!detailed)}
					class="text-[11px] font-mono text-accent-soft-fg hover:underline cursor-pointer"
					title={detailed ? 'Show hosts as one compact row' : 'Show role, architecture and IP of every host'}
				>
					{detailed ? 'Less' : 'Details'}
				</button>
			</div>
		</div>

		{#if !detailed}
			<div class="flex flex-wrap gap-1.5">
				{#each hosts as host (host.id)}
					{const isSelected = $derived(selectedHost === host.id)}
					<button
						type="button"
						aria-pressed={isSelected}
						onclick={() => {
							selectedHost = isSelected ? null : host.id;
						}}
						title={host.ip ? `${host.role} · ${host.ip}` : host.role}
						class="flex items-center gap-1.5 px-2 py-1 rounded-lg border text-xs font-mono transition-colors cursor-pointer {isSelected
							? 'bg-accent-soft border-accent/50 text-heading ring-1 ring-accent/30'
							: 'bg-surface/60 border-line text-fg hover:bg-surface-high hover:text-heading'}"
					>
						{#if host.icon}
							<span aria-hidden="true">{host.icon}</span>
						{/if}
						<span class="font-semibold">{host.name}</span>
						{#if health[host.id]}
							<StatusDot
								status={health[host.id]}
								size="sm"
								label={health[host.id] === 'healthy' ? 'All checked services up' : 'Has services that are down'}
							/>
						{/if}
						<span class="text-[10px] text-muted" title="{counts[host.id] ?? 0} services">{counts[host.id] ?? 0}</span>
					</button>
				{/each}
			</div>
		{:else}
			<div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
				{#each hosts as host (host.id)}
					{const isSelected = $derived(selectedHost === host.id)}
					{const count = $derived(counts[host.id] ?? 0)}
					<div
						class="group flex flex-col p-2.5 rounded-xl border transition-colors text-left {isSelected
							? 'bg-accent-soft border-accent/50 shadow-2xs ring-1 ring-accent/30'
							: 'bg-surface/60 border-line hover:bg-surface-high hover:border-outline/50'}"
					>
						<button
							type="button"
							aria-pressed={isSelected}
							onclick={() => {
								selectedHost = isSelected ? null : host.id;
							}}
							class="flex-1 text-left cursor-pointer"
						>
							<div class="flex items-center justify-between gap-1 mb-1">
								<span class="font-semibold text-xs text-heading group-hover:text-accent-soft-fg transition-colors font-mono truncate flex items-center gap-1">
									{#if host.icon}
										<span aria-hidden="true">{host.icon}</span>
									{/if}
									<span class="truncate">{host.name}</span>
									{#if health[host.id]}
										<StatusDot
											status={health[host.id]}
											size="sm"
											label={health[host.id] === 'healthy' ? 'All checked services up' : 'Has services that are down'}
										/>
									{/if}
								</span>
								<div class="flex items-center gap-1 shrink-0">
									{#if host.arch}
										<span class="text-[9px] font-mono uppercase px-1 rounded bg-surface-high text-fg">
											{formatArch(host.arch)}
										</span>
									{/if}
									<span class="text-[9px] font-mono px-1 rounded bg-surface-high text-fg" title="{count} services">
										{count}
									</span>
								</div>
							</div>

							<p class="text-[10px] text-muted line-clamp-1 leading-tight mb-2">
								{host.role}
							</p>
						</button>

						{#if host.ip}
							{const ip = $derived(host.ip)}
							<button
								type="button"
								onclick={() => copyIp(ip, host.id)}
								aria-label="Copy {host.name} IP address"
								class="mt-auto self-start text-[10px] font-mono px-1.5 py-0.5 rounded bg-surface-high hover:bg-accent-soft text-fg hover:text-accent-soft-fg transition-colors flex items-center gap-1 cursor-pointer"
								title="Copy IP"
							>
								<span>{copiedHost === host.id ? '✓ Copied' : ip}</span>
							</button>
						{/if}
					</div>
				{/each}
			</div>
		{/if}
	</section>
{/if}
