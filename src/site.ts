/**
 * Holding page switch.
 *
 * true:  the site shows one holding page (src/components/Holding.astro) in
 *        place of its sections.
 * false: the full site.
 *
 * Nothing else has to change with it: the sections stay in the repo and are
 * still type-checked while the holding page is shown.
 */
export const HOLDING: boolean = true;
