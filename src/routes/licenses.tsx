import { createFileRoute } from '@tanstack/react-router';
import { LicensesScreen } from '@/components/mt5/screens/Licenses';
import { pageHead } from '@/lib/head';
export const Route = createFileRoute('/licenses')({
  head: () => ({ ...pageHead('License management – MetaTrader 5', 'Private device licensing for the MetaTrader simulator and connected apps.'), meta: [...pageHead('License management – MetaTrader 5', 'Private device licensing for the MetaTrader simulator and connected apps.').meta, { name: 'robots', content: 'noindex, nofollow' }] }),
  component: LicensesScreen,
});
