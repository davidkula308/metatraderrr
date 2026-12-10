
- A theme picked in Settings is a device-only preference that overrides the controller's theme; without one the controller's theme applies. Why: controller re-sends must not flip a phone back, and one phone's choice must not change others.

- iPhone Trade tab font weights come from the device-only boldness level in `src/lib/interface.ts` via `--trade-weight-heavy/light` on the document; CSS reads them with fallbacks and never hard-codes weights. Why: Admin's boldness bar and its preview must drive the real tab, and Tailwind `font-*` utilities inline theme values so they cannot follow the variable.
