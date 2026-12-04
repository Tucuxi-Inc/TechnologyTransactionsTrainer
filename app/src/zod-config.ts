import { z } from 'zod';

// Zod otherwise probes `new Function('')` to see whether it may compile validators. Under this
// app's content security policy the probe is refused and reported as a policy violation. Jitless
// mode skips the probe. Import this first, before any schema is built or used.
z.config({ jitless: true });
