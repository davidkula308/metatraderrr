# Trading calculations
- Pass the controller outcome explicitly to the shared win selector; local mixed simulations opt in explicitly. Why: missing remote outcomes must not introduce losses.
- Target close prices represent price-only profit; settlement adds swap and commission separately. Why: fees must not distort assigned price outcomes or history reconciliation.