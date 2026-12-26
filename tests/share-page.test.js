import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';

const html = fs.readFileSync(path.resolve(process.cwd(), 'public/share.html'), 'utf8');

describe('share fallback page', function() {
  it('shows the invite and opens WhatsApp with the same custom text', function() {
    const text = '🎓 *JAMB & WAEC 2026 FREE Practice!* 🔥\n\n👉 Start: https://example.com';
    const dom = new JSDOM(html, {
      runScripts: 'dangerously',
      url: 'https://example.com/share?text=' + encodeURIComponent(text)
    });
    const doc = dom.window.document;

    expect(doc.getElementById('preview').textContent).toBe(text);

    const href = doc.getElementById('openWa').getAttribute('href');
    expect(href.indexOf('whatsapp://send?text=')).toBe(0);
    expect(decodeURIComponent(href.slice('whatsapp://send?text='.length))).toBe(text);

    expect(doc.getElementById('copyBtn').textContent).toContain('Copy');
    dom.window.close();
  });

  it('builds a JAMB/WAEC invite for its own origin when no text is passed', function() {
    const dom = new JSDOM(html, {
      runScripts: 'dangerously',
      url: 'https://jamb-lab.vercel.app/share'
    });
    const doc = dom.window.document;
    const preview = doc.getElementById('preview').textContent;

    expect(preview).toContain('JAMB');
    expect(preview).toContain('WAEC');
    expect(preview).toContain('https://jamb-lab.vercel.app');

    const href = doc.getElementById('openWa').getAttribute('href');
    expect(decodeURIComponent(href.slice('whatsapp://send?text='.length))).toBe(preview);
    dom.window.close();
  });
});
