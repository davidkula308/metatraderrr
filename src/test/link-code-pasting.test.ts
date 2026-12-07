import { describe, expect, it } from 'vitest';
import { redeemInput } from '@/lib/licensing/pairing.server';

const code = `MT5-LINK-${'A1B2C3D4'.repeat(4)}`;

describe('Pasted MT5 link codes', () => {
  it.each([
    ['plain', code],
    ['lower case with spaces', `  ${code.toLowerCase()} \n`],
    ['wrapped across lines', `${code.slice(0, 20)}\n${code.slice(20)}`],
    ['with a label', `App link code: ${code}`],
    ['with mobile dashes and hidden characters', code.replace(/-/g, '\u2011').replace('LINK', 'LI\u200BNK')],
  ])('reads a %s code', (_name, pasted) => {
    expect(redeemInput.parse({ target: 'remote', code: pasted }).code).toBe(code);
  });

  it.each([['Remote', 'remote'], [' EXNESS ', 'exness'], ['broker', 'exness'], ['Binancee', 'binance']])('reads target %s', (sent, target) => {
    expect(redeemInput.parse({ target: sent, code }).target).toBe(target);
  });

  it('still refuses text without one complete code', () => {
    expect(redeemInput.safeParse({ target: 'remote', code: code.slice(0, -1) }).success).toBe(false);
    expect(redeemInput.safeParse({ target: 'remote', code: `${code} ${code.replace('A1', 'FF')}` }).success).toBe(false);
    expect(redeemInput.safeParse({ target: 'mt4', code }).success).toBe(false);
  });
});
