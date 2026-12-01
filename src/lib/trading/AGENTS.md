# Trading calculations
- Pass the controller outcome explicitly to the shared win selector; local mixed simulations opt in explicitly. Why: missing remote outcomes must not introduce losses.
- Target close prices represent price-only profit; settlement adds swap and commission separately. Why: fees must not distort assigned price outcomes or history reconciliation.
- Continuous opening style (rolling/batch), cooldown-after-N and loss/profit phase seconds live in AdminConfig and are shared by Admin and HFT via autoGroupSize/autoGap/phasedLife. Why: one execution contract for every source.
- The per-minute tick refreshes only licensed accounts with open positions or an active engine (stalest first, a few in parallel) and runs crypto receipt delivery alongside; any request simulates at most the last `MAX_CATCH_UP_MS` of a gap. Why: a sequential pass over every account never finished, freezing accounts and starving receipts.
- History logs are bounded inside the commit functions (newest rows per account plus every balance deal); never add unbounded log writes. Why: continuous bots filled storage with millions of rows the app never shows.
- The client polls fast only while positions or the engine are live. Why: idle phones must not flood the server.
- Remote readings report execution settings from the saved Admin record, and Admin edits to them advance the remote version/updatedAt. Why: both controllers must show the settings in force, and stale controller requests must not undo Admin.
- Open-trade marks are a pure function of ticket and time step, the step length coming from the Admin speed percentage in account state; no caller passes randomness. Why: phone and server must show the same value at the saved pace, whichever app sent the trades.
