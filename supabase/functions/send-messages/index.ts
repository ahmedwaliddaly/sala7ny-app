// The function "send-messages". How to install it: docs/DATABASE-PLAN.md, section I. The work is in handler.ts.
import { handle, settings } from './handler.ts';

// @ts-ignore: Deno exists where Supabase runs this
Deno.serve((req: Request) => handle(req, settings((name) => Deno.env.get(name))));
