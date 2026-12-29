import { handler } from './handler.js';

Deno.serve((req: Request) => handler(req, (k: string) => Deno.env.get(k)));
