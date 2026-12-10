
- A theme picked in Settings is a device-only preference that overrides the controller's theme; without one the controller's theme applies. Why: controller re-sends must not flip a phone back, and one phone's choice must not change others.

- Trade-tab font weights (both looks; Android adds fixed offsets so the default percentage equals its original weights) come from the device-only 0–100 percentage in `src/lib/interface.ts`; preserve v1 levels by reading them as percentages when v2 is absent. Draft edits drive preview-only weight variables; Save applies them to the document. Why: 1% precision must preserve old preferences, and unsaved edits must not change the real Trade tab.
- Trade and its boldness preview must load fonts with a variable weight axis; balance/price weights must change below the default too. Why: static font files and a minimum-weight plateau make saved percentage changes look ignored.
