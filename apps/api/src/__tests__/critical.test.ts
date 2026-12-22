import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { validateDataUrlUpload, validateRawBase64Upload } from '../lib/upload-validation';
import { isValidArgentineCuit, todayAfipInt, buildAfipQrUrl } from '../services/afip.service';
import { encryptSecret, decryptSecret } from '../lib/crypto';
import { verifyMpWebhookSignature } from '../lib/mercadopago';

test('upload-validation: rechaza SVG y HTML (prevención Stored XSS)', () => {
  const svg = `data:image/svg+xml;base64,${Buffer.from('<svg onload=alert(1)></svg>').toString('base64')}`;
  const html = `data:text/html;base64,${Buffer.from('<script>alert(1)</script>').toString('base64')}`;
  assert.equal(validateDataUrlUpload(svg, 'image').ok, false);
  assert.equal(validateDataUrlUpload(html, 'image_or_pdf').ok, false);
});

test('upload-validation: acepta PNG y PDF válidos por magic bytes y rechaza MIME falsificado', () => {
  const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
  const validPng = `data:image/png;base64,${pngHeader.toString('base64')}`;
  assert.equal(validateDataUrlUpload(validPng, 'image').ok, true);

  const fakePng = `data:image/png;base64,${Buffer.from('<script>evil()</script>').toString('base64')}`;
  assert.equal(validateDataUrlUpload(fakePng, 'image').ok, false);

  const pdfHeader = Buffer.from('%PDF-1.4\n1 0 obj\nendobj\n');
  assert.equal(validateRawBase64Upload(pdfHeader.toString('base64'), 'pdf').ok, true);
  assert.equal(validateRawBase64Upload(pdfHeader.toString('base64'), 'image').ok, false);
});

test('AFIP: validación Módulo 11 de CUIT argentino', () => {
  assert.equal(isValidArgentineCuit('20-11111111-2'), true);
  assert.equal(isValidArgentineCuit('30-70965322-5'), true);
  assert.equal(isValidArgentineCuit('20-11111111-9'), false);
  assert.equal(isValidArgentineCuit('12345'), false);
});

test('AFIP: fecha en zona horaria Argentina (no UTC) y payload QR RG 4892', () => {
  // 2026-12-22T01:30:00Z = 2026-12-21 22:30 ART
  const lateNightAr = new Date('2026-12-22T01:30:00.000Z');
  assert.equal(todayAfipInt(lateNightAr), 20261221);

  const qrUrl = buildAfipQrUrl({
    cuit: '20111111112',
    puntoVenta: 1,
    cbteType: 11,
    invoiceNumber: 42,
    total: 1500.5,
    date: lateNightAr,
    cae: '74123456789012',
  });
  assert.ok(qrUrl.startsWith('https://www.afip.gob.ar/fe/qr/?p='));
  const decoded = JSON.parse(Buffer.from(qrUrl.split('?p=')[1], 'base64').toString('utf8'));
  assert.equal(decoded.fecha, '2026-12-21');
  assert.equal(decoded.cuit, 20111111112);
  assert.equal(decoded.nroCmp, 42);
  assert.equal(decoded.importe, 1500.5);
});

test('crypto: cifrado AES-256-GCM roundtrip funciona con clave cacheada', () => {
  process.env.API_SECRET_KEY = 'test-secret-key-with-at-least-32-characters-long';
  const plain = '-----BEGIN PRIVATE KEY-----\nSECRET_KEY_MATERIAL\n-----END PRIVATE KEY-----';
  const enc = encryptSecret(plain);
  assert.notEqual(enc, plain);
  assert.equal(decryptSecret(enc), plain);
});

test('Mercado Pago webhook: fail-closed en producción sin secret y valida HMAC correcto', () => {
  const prevEnv = process.env.NODE_ENV;
  const prevSecret = process.env.MP_WEBHOOK_SECRET;
  try {
    process.env.NODE_ENV = 'production';
    delete process.env.MP_WEBHOOK_SECRET;
    assert.equal(verifyMpWebhookSignature({ dataId: '12345' }), false);

    process.env.MP_WEBHOOK_SECRET = 'super-secret-mp';
    const manifest = 'id:12345;request-id:req-1;ts:1700000000;';
    const sig = crypto.createHmac('sha256', 'super-secret-mp').update(manifest).digest('hex');
    assert.equal(
      verifyMpWebhookSignature({ xSignature: `ts=1700000000,v1=${sig}`, xRequestId: 'req-1', dataId: '12345' }),
      true,
    );
    assert.equal(
      verifyMpWebhookSignature({ xSignature: 'ts=1700000000,v1=deadbeef', xRequestId: 'req-1', dataId: '12345' }),
      false,
    );
  } finally {
    process.env.NODE_ENV = prevEnv;
    if (prevSecret === undefined) delete process.env.MP_WEBHOOK_SECRET;
    else process.env.MP_WEBHOOK_SECRET = prevSecret;
  }
});
