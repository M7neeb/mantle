<script lang="ts">
  /** The world cut through the middle: crust, mantle, core. The crust gets shorter as it is destroyed. */
  let { integrity }: { integrity: number } = $props();
  const round = 2 * Math.PI * 17;
</script>

<svg width="40" height="40" viewBox="0 0 40 40" fill="none" aria-hidden="true">
  <circle cx="20" cy="20" r="15" fill="#6e2710" />
  <circle cx="20" cy="20" r="10.500" fill="#d9541f" />
  <circle cx="20" cy="20" r="5" fill="#ffc27a" />
  <circle cx="20" cy="20" r="17" stroke="#3a302a" stroke-width="3" />
  <circle cx="20" cy="20" r="17" stroke="#ede3d2" stroke-width="3" stroke-dasharray="{round * integrity} {round}" transform="rotate(-90 20 20)" />
</svg>
