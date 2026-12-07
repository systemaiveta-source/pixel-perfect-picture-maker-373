import { describe, expect, it } from 'bun:test';
import { APP_ORIGIN, PASSWORD_RESET_REDIRECT, authErrorMessage, classifyAccessError, isValidEmail, normalizeEmail } from '../utils/authAccess';

describe('promoter access rules', () => {
  it('sends password recovery to the official domain only', () => {
    expect(APP_ORIGIN).toBe('https://whatsshop.app');
    expect(PASSWORD_RESET_REDIRECT).toBe('https://whatsshop.app/restablecer');
  });

  it('normalizes the email before any auth call', () => {
    expect(normalizeEmail('  VivasPerez@Gmail.COM ')).toBe('vivasperez@gmail.com');
    expect(isValidEmail(' Promotor@Correo.com ')).toBe(true);
    expect(isValidEmail('promotor@correo')).toBe(false);
    expect(isValidEmail('')).toBe(false);
  });

  it('ends the session only for a real permission refusal, not a temporary failure', () => {
    expect(classifyAccessError(null)).toBe('none');
    expect(classifyAccessError({ code: '42501', message: 'x' })).toBe('denied');
    expect(classifyAccessError({ code: 'P0001', message: 'No autorizado' })).toBe('denied');
    expect(classifyAccessError({ code: '', message: 'TypeError: Failed to fetch' })).toBe('temporary');
    expect(classifyAccessError({ code: '57014', message: 'statement timeout' })).toBe('temporary');
  });

  it('refuses a duplicate signup with a clear message and hides raw errors', () => {
    expect(authErrorMessage(new Error('User already registered'), 'x')).toMatch(/ya tiene una cuenta/);
    expect(authErrorMessage(new Error('some internal detail'), 'No se pudo completar.')).toBe('No se pudo completar.');
  });
});
