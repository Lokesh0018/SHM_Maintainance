import type { SessionUser } from '@businessos/shared';

export interface AuthContext {
  sessionId: string;
  user: SessionUser;
  mfaPending: boolean;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}
