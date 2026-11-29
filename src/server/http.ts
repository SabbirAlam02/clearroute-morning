import type { Request, RequestHandler, Response } from 'express';
import type { ZodError } from 'zod';

/** Forward promise rejections to the Express 4 error middleware. */
export function asyncRoute(handle: (req: Request, res: Response) => Promise<void>): RequestHandler {
  return (req, res, next) => { void handle(req, res).catch(next); };
}

export function validationFailure(error: ZodError) {
  return {
    error: error.issues[0]?.message ?? 'Invalid request.',
    fieldErrors: error.flatten().fieldErrors
  };
}
