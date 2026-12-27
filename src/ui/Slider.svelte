<script lang="ts">
  let { label, value, min, max, show, change, step = 'any' }: { label: string; value: number; min: number; max: number; show?: string; change: (v: number) => void; step?: number | 'any' } = $props();
  const at = $derived(`${(((value - min) / (max - min)) * 100).toFixed(1)}%`);
</script>

<label>
  <span class="name">{label}</span>
  <input type="range" {min} {max} {step} {value} style:--at={at} aria-valuetext={show} oninput={(e) => change(Number(e.currentTarget.value))} />
  {#if show}<span class="show num">{show}</span>{/if}
</label>

<style>
  label { display: grid; grid-template-columns: 62px 1fr auto; align-items: center; gap: 10px; min-height: 36px; }
  .name { color: var(--dim); }
  .show { min-width: 56px; text-align: right; }
</style>
