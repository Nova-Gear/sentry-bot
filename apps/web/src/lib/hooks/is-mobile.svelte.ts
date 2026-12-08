import { MediaQuery } from 'svelte/reactivity';

const DEFAULT_MOBILE_BREAKPOINT = 768;

export class IsMobile extends MediaQuery {
  /**
   * @param breakpoint Lebar maksimum (px) yang dianggap "mobile".
   *   `0` menonaktifkan mode mobile sepenuhnya (selalu desktop).
   */
  constructor(breakpoint: number = DEFAULT_MOBILE_BREAKPOINT) {
    super(breakpoint <= 0 ? 'max-width: 0px' : `max-width: ${breakpoint - 1}px`);
  }
}
