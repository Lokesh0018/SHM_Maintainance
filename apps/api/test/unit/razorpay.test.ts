import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { verifyWebhookSignature } from '../../src/modules/razorpay/gateway.js';
import { testEnv } from '../test-env.js';

describe('Razorpay webhook signature', () => {
  const secret = 'test-webhook-secret';
  const body = Buffer.from('{"entity":"event","event":"subscription.charged"}');
  const good = createHmac('sha256', secret).update(body).digest('hex');

  it('accepts the HMAC-SHA256 of the exact raw body', () => {
    expect(verifyWebhookSignature(body, good, secret)).toBe(true);
    expect(verifyWebhookSignature(body, good.toUpperCase(), secret)).toBe(true);
  });

  it('rejects a changed body, a wrong secret and malformed signatures', () => {
    const altered = Buffer.from(`${body.toString()} `);
    expect(verifyWebhookSignature(altered, good, secret)).toBe(false);
    expect(verifyWebhookSignature(body, good, 'other-secret')).toBe(false);
    expect(verifyWebhookSignature(body, good.slice(0, 63), secret)).toBe(false);
    expect(verifyWebhookSignature(body, `${good}00`, secret)).toBe(false);
    expect(verifyWebhookSignature(body, 'z'.repeat(64), secret)).toBe(false);
    expect(verifyWebhookSignature(body, '', secret)).toBe(false);
  });
});

describe('Razorpay credentials configuration', () => {
  it('is optional', () => {
    expect(testEnv().RAZORPAY_KEY_ID).toBeUndefined();
    expect(
      testEnv({ RAZORPAY_KEY_ID: '', RAZORPAY_KEY_SECRET: '' }).RAZORPAY_KEY_ID,
    ).toBeUndefined();
  });

  it('needs both the key ID and the secret', () => {
    expect(() => testEnv({ RAZORPAY_KEY_ID: 'rzp_test_abc123' })).toThrow(/RAZORPAY_KEY_SECRET/);
  });

  it('refuses a live key in test mode and a test key in live mode', () => {
    expect(() => testEnv({ RAZORPAY_KEY_ID: 'rzp_live_abc123', RAZORPAY_KEY_SECRET: 'x' })).toThrow(
      /not a test key/,
    );
    expect(() =>
      testEnv({
        RAZORPAY_MODE: 'live',
        RAZORPAY_LIVE_APPROVED: 'true',
        RAZORPAY_KEY_ID: 'rzp_test_abc123',
        RAZORPAY_KEY_SECRET: 'x',
      }),
    ).toThrow(/not a live key/);
  });

  it('refuses live mode without explicit owner approval', () => {
    expect(() =>
      testEnv({
        RAZORPAY_MODE: 'live',
        RAZORPAY_KEY_ID: 'rzp_live_abc123',
        RAZORPAY_KEY_SECRET: 'x',
      }),
    ).toThrow(/owner approval/);
    expect(
      testEnv({
        RAZORPAY_MODE: 'live',
        RAZORPAY_LIVE_APPROVED: 'true',
        RAZORPAY_KEY_ID: 'rzp_live_abc123',
        RAZORPAY_KEY_SECRET: 'x',
      }).RAZORPAY_MODE,
    ).toBe('live');
  });
});
