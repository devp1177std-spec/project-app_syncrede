import { describe, it, expect } from 'vitest';
import { formatFirebaseAuthError } from './errors';

describe('formatFirebaseAuthError', () => {
  it('returns friendly message for invalid credential', () => {
    const msg = formatFirebaseAuthError({ code: 'auth/invalid-credential' });
    expect(msg).toBe('Invalid email or password. Please verify your details.');
  });

  it('returns friendly message for email already in use', () => {
    const msg = formatFirebaseAuthError({ code: 'auth/email-already-in-use' });
    expect(msg).toBe('An account with this email already exists. Try logging in instead.');
  });

  it('returns friendly message for weak password', () => {
    const msg = formatFirebaseAuthError({ code: 'auth/weak-password' });
    expect(msg).toBe(
      'Password is too weak. Please choose a stronger password (at least 8 characters).',
    );
  });

  it('returns friendly message for popup closed by user', () => {
    const msg = formatFirebaseAuthError({ code: 'auth/popup-closed-by-user' });
    expect(msg).toBe('Sign in was cancelled before completion.');
  });

  it('returns friendly message for unauthorized domain', () => {
    const msg = formatFirebaseAuthError({ code: 'auth/unauthorized-domain' });
    expect(msg).toBe(
      'This domain is not authorized for Firebase sign-in. Check Firebase Console authorized domains.',
    );
  });

  it('returns friendly message for user-token-expired', () => {
    const msg = formatFirebaseAuthError({ code: 'auth/user-token-expired' });
    expect(msg).toBe('Your session has expired. Please sign in again to continue.');
  });

  it('returns friendly message for raw Firebase Error (auth/user-token-expired)', () => {
    const msg = formatFirebaseAuthError({ message: 'Firebase: Error (auth/user-token-expired).' });
    expect(msg).toBe('Your session has expired. Please sign in again to continue.');
  });

  it('returns friendly message for id-token-expired', () => {
    const msg = formatFirebaseAuthError({ code: 'auth/id-token-expired' });
    expect(msg).toBe('Your session has expired. Please sign in again to continue.');
  });

  it('handles fallback for unknown errors', () => {
    const msg = formatFirebaseAuthError({ message: 'Custom server error' });
    expect(msg).toBe('Custom server error');
  });

  it('handles empty or null errors', () => {
    const msg = formatFirebaseAuthError(null);
    expect(msg).toBe('An unexpected error occurred. Please try again.');
  });
});
