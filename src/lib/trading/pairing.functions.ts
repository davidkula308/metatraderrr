import { createServerFn } from '@tanstack/react-start';
import { getRequest } from '@tanstack/react-start/server';
import { z } from 'zod';
import { PAIRING_TARGETS } from './pairing-rules';

export const generateAppLink = createServerFn({ method: 'POST' })
  .inputValidator((value: unknown) => z.object({ target: z.enum(PAIRING_TARGETS) }).parse(value))
  .handler(async ({ data }) => {
    const request = getRequest();
    const origin = request.headers.get('origin');
    if (origin && origin !== new URL(request.url).origin) throw new Error('Origin not allowed');
    const raw = request.headers.get('x-app-license');
    if (!raw || raw.length > 3000) throw new Error('Activate your customer license in MT5 before linking apps');
    const { createPairing } = await import('./pairing.server');
    return createPairing(JSON.parse(raw), data.target);
  });