<script lang="ts">
  import type { Snippet } from 'svelte';
  import { onMount } from 'svelte';
  import Icon from './Icon.svelte';
  let { title, close, children, head }: { title: string; close: () => void; children: Snippet; head?: Snippet } = $props();
  let box = $state<HTMLElement>();
  onMount(() => box?.focus());
</script>

<!-- Leaves the world in view: beside it on a wide screen, below it on a phone. -->
<div class="sheet" role="dialog" aria-label={title} tabindex="-1" bind:this={box}>
  <div class="top"><h1 class="wide">{title}</h1><button class="x" onclick={close} aria-label="Close"><Icon name="close" /></button></div>
  {#if head}{@render head()}{/if}
  <div class="scroll">{@render children()}</div>
</div>

<style>
  .sheet { position: fixed; z-index: 3; top: calc(env(safe-area-inset-top) + 10px); right: calc(env(safe-area-inset-right) + 10px); bottom: 10px; width: 350px; background: var(--ground); border-radius: 6px; display: flex; flex-direction: column; padding: 8px 0 0; outline: none; animation: in 0.4s var(--ease); }
  @keyframes in { from { transform: translateX(24px); clip-path: inset(0 0 0 50%); } }
  .top { display: flex; justify-content: space-between; align-items: center; padding: 0 6px 0 16px; flex: none; }
  h1 { font-size: 19px; font-weight: 680; }
  .x { width: 44px; height: 44px; display: grid; place-items: center; }
  .scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 0 16px calc(env(safe-area-inset-bottom) + 14px); overscroll-behavior: contain; scrollbar-color: var(--line) transparent; }
  @media (hover: hover) { .x:hover { color: var(--hot); } }
  @media (max-width: 700px) and (min-height: 481px) {
    .sheet { top: auto; left: 0; right: 0; bottom: 0; width: auto; height: 54vh; height: 54dvh; border-radius: 8px 8px 0 0; }
    @keyframes in { from { transform: translateY(24px); clip-path: inset(50% 0 0 0); } }
  }
</style>
