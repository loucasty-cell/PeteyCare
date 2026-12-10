import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: sign in with Google to perform this action.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: missing authentication token.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.user = decoded;
    next();
  } catch (error) {
    console.error('Firebase token verification failed:', error);
    res.status(401).json({ error: 'Unauthorized: invalid or expired authentication token.' });
  }
};

export const optionalAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader) {
    next();
    return;
  }
  if (!authHeader.startsWith('Bearer ')) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(401).json({
      ok: false,
      durable: false,
      status: 'unauthorized',
      code: 'UNAUTHORIZED',
      retryable: false,
      error: 'Unauthorized: Authorization header must use Bearer token format.',
    });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(401).json({
      ok: false,
      durable: false,
      status: 'unauthorized',
      code: 'UNAUTHORIZED',
      retryable: false,
      error: 'Unauthorized: missing authentication token.',
    });
    return;
  }
  try {
    req.user = await adminAuth.verifyIdToken(token);
    next();
  } catch {
    res.setHeader('Cache-Control', 'no-store');
    res.status(401).json({
      ok: false,
      durable: false,
      status: 'unauthorized',
      code: 'UNAUTHORIZED',
      retryable: false,
      error: 'Unauthorized: invalid or expired authentication token.',
    });
  }
};
