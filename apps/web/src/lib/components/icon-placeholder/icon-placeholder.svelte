<script lang="ts">
/**
 * IconPlaceholder — komponen shadcn-svelte untuk memilih ikon berdasarkan icon
 * library yang dipakai. Registry `nova` mengirim nama ikon lewat prop
 * (`lucide="XIcon"`, dst.) agar satu sumber mendukung banyak library.
 *
 * Project ini memakai lucide (`@lucide/svelte`). Peta di bawah sengaja STATIS
 * (hanya ikon yang dipakai komponen ui) supaya bundel tidak menarik ribuan ikon.
 */

import {
  Check as CheckIcon,
  ChevronDown as ChevronDownIcon,
  ChevronRight as ChevronRightIcon,
  ChevronUp as ChevronUpIcon,
  CircleCheck as CircleCheckIcon,
  Info as InfoIcon,
  Loader2 as Loader2Icon,
  Minus as MinusIcon,
  OctagonX as OctagonXIcon,
  PanelLeft as PanelLeftIcon,
  TriangleAlert as TriangleAlertIcon,
  X as XIcon,
} from '@lucide/svelte';
import type { HTMLAttributes } from 'svelte/elements';

interface Props extends HTMLAttributes<SVGSVGElement> {
  lucide?: string;
  tabler?: string;
  hugeicons?: string;
  phosphor?: string;
  remixicon?: string;
}

let {
  lucide,
  tabler: _tabler,
  hugeicons: _hugeicons,
  phosphor: _phosphor,
  remixicon: _remixicon,
  ...rest
}: Props = $props();

const ICONS = {
  XIcon,
  CheckIcon,
  MinusIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  ChevronRightIcon,
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  PanelLeftIcon,
  TriangleAlertIcon,
} as const;

const Icon = $derived(lucide ? (ICONS[lucide as keyof typeof ICONS] ?? null) : null);
</script>

{#if Icon}
  <Icon {...rest} />
{/if}
