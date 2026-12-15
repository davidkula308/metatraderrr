
- A theme picked in Settings is a device-only preference that overrides the controller's theme; without one the controller's theme applies. Why: controller re-sends must not flip a phone back, and one phone's choice must not change others.

- Trade-tab font weights (both looks) come from the device-only 0–100 boldness percentage in `src/lib/interface.ts` as three variables: headings/profits, Balance/Equity/Margin rows, and prices; text size is a separate device-only percentage applied by scaling whole rows. Draft edits drive preview-only variables; Save applies them to the document. Why: account rows must reach real bold independently of prices, and unsaved edits must not change the real Trade tab.
- Trade and its boldness preview must load fonts with a variable weight axis; balance/price weights must change below the default too. Why: static font files and a minimum-weight plateau make saved percentage changes look ignored.
