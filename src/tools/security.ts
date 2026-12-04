import { PDFDocument } from '@cantoo/pdf-lib';
import { baseName, pdfOut } from '../lib/files';
import { loadPdf, UserError } from './common';
import { I } from './icons';
import type { Tool } from './types';

export const protect: Tool = {
  id: 'protect', name: 'Protect PDF', category: 'security', icon: I.protect, color: '#1d4ed8',
  desc: 'Add a password with strong AES-256 encryption.',
  input: 'pdf', action: 'Protect PDF', keywords: 'password encrypt lock secure',
  fields: [
    { type: 'password', key: 'pw', label: 'Password', default: '', required: true },
    { type: 'password', key: 'pw2', label: 'Repeat password', default: '', required: true },
    { type: 'checkbox', key: 'print', label: 'Allow printing', default: true },
    { type: 'checkbox', key: 'copy', label: 'Allow copying text', default: true },
    { type: 'checkbox', key: 'modify', label: 'Allow editing', default: false },
    { type: 'select', key: 'alg', label: 'Encryption', default: 'AES-256', options: [['AES-256', 'AES-256 (recommended)'], ['AES-128', 'AES-128 (older readers)']] },
  ],
  note: "Keep your password safe — it can't be recovered.",
  async run({ files, opts }) {
    if (!opts.pw) throw new UserError('Enter a password.');
    if (opts.pw !== opts.pw2) throw new UserError("The passwords don't match.");
    if (String(opts.pw).length < 4) throw new UserError('Use at least 4 characters.');
    const doc = await loadPdf(files[0]);
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    const owner = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    doc.encrypt({
      userPassword: opts.pw,
      ownerPassword: owner,
      algorithm: opts.alg,
      permissions: {
        printing: opts.print ? 'highResolution' : false,
        copying: !!opts.copy,
        modifying: !!opts.modify,
        annotating: !!opts.modify,
        fillingForms: true,
        contentAccessibility: true,
        documentAssembly: !!opts.modify,
      },
    });
    return [pdfOut(`${baseName(files[0].name)}_protected`, await doc.save({ useObjectStreams: false }))];
  },
};

export const unlock: Tool = {
  id: 'unlock', name: 'Unlock PDF', category: 'security', icon: I.unlock, color: '#0369a1',
  desc: 'Remove the password from a PDF you can open.',
  input: 'pdf', action: 'Unlock PDF', keywords: 'remove password decrypt open',
  fields: [{ type: 'password', key: 'pw', label: 'Current password', default: '', help: 'Leave empty if the PDF opens without one but has restrictions.' }],
  async run({ files, opts }) {
    const wasLocked = (await PDFDocument.load(await files[0].bytes(), { ignoreEncryption: true }).catch(() => null))?.isEncrypted ?? true;
    const doc = await loadPdf(files[0], { password: opts.pw ?? '' });
    return [{
      ...pdfOut(`${baseName(files[0].name)}_unlocked`, await doc.save({ useObjectStreams: true })),
      note: wasLocked ? 'Password and restrictions removed.' : 'This PDF was not password-protected.',
    }];
  },
};
