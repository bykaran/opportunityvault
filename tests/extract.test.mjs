import test from 'node:test';
import assert from 'node:assert/strict';
import { extractFromHtml, parseDate, canonicalUrl, isPrivateAddress, urlProblem, guessCategory } from '../shared/extract-core.mjs';

const jsonld = `<html><head><title>PhD Position in Materials | Example Univ</title>
<meta property="og:site_name" content="Example Univ">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"JobPosting","title":"PhD Position in Computational Materials Science","hiringOrganization":{"@type":"Organization","name":"Technical University of Denmark"},
"jobLocation":{"@type":"Place","address":{"@type":"PostalAddress","addressLocality":"Kongens Lyngby","addressCountry":"DK"}},
"validThrough":"2027-02-15T23:59","description":"<p>Develop <b>fatigue</b> models.</p><p>Fully funded.</p>","baseSalary":{"@type":"MonetaryAmount","currency":"DKK","value":{"@type":"QuantitativeValue","minValue":30000,"maxValue":34000,"unitText":"MONTH"}}}</script></head><body><h1>PhD Position</h1></body></html>`;

test('JSON-LD JobPosting is preferred', () => {
  const r = extractFromHtml(jsonld, 'https://www.dtu.dk/jobs/phd?utm_source=x#top');
  assert.equal(r.fields.title, 'PhD Position in Computational Materials Science');
  assert.equal(r.fields.institution, 'Technical University of Denmark');
  assert.equal(r.fields.city, 'Kongens Lyngby');
  assert.equal(r.fields.deadline, '2027-02-15');
  assert.equal(r.fields.deadline_type, 'fixed');
  assert.equal(r.fields.category, 'PhD');
  assert.match(r.fields.description, /Develop fatigue models/);
  assert.match(r.fields.salary, /30000-34000 DKK per month/);
  assert.equal(r.fields.source_url, 'https://www.dtu.dk/jobs/phd');
  assert.equal(r.method.title, 'json-ld');
});

test('falls back to Open Graph, headings and text', () => {
  const html = `<html><head><title>Postdoc in Fatigue Modelling - RWTH</title><meta property="og:site_name" content="RWTH Aachen University"><meta property="og:title" content="Postdoctoral Researcher in Fatigue Modelling - RWTH Aachen University"></head>
  <body><main><h1>Postdoctoral Researcher</h1><p>Application deadline: 1 March 2027. Contact: jobs@rwth-aachen.de</p><p>The position is fully funded.</p></main></body></html>`;
  const r = extractFromHtml(html, 'https://www.rwth-aachen.de/job/1');
  assert.equal(r.fields.title, 'Postdoctoral Researcher in Fatigue Modelling');
  assert.equal(r.fields.institution, 'RWTH Aachen University');
  assert.equal(r.fields.deadline, '2027-03-01');
  assert.equal(r.fields.category, 'Postdoc');
  assert.equal(r.fields.contact_email, 'jobs@rwth-aachen.de');
  assert.equal(r.fields.country, 'Germany');
});

test('unknown deadline is never turned into "no deadline"', () => {
  const r = extractFromHtml('<html><head><title>Engineer</title></head><body>Join us</body></html>', 'https://example.com/x');
  assert.equal(r.fields.deadline_type, 'unknown');
  assert.ok(r.missing.includes('deadline'));
  const rolling = extractFromHtml('<html><body><h1>Intern</h1>We review applications on a rolling basis.</body></html>', 'https://example.com/y');
  assert.equal(rolling.fields.deadline_type, 'rolling');
});

test('date parsing', () => {
  assert.equal(parseDate('15 February 2027'), '2027-02-15');
  assert.equal(parseDate('Feb 15, 2027'), '2027-02-15');
  assert.equal(parseDate('2027-02-15T10:00'), '2027-02-15');
  assert.equal(parseDate('15.02.2027'), '2027-02-15');
  assert.equal(parseDate('31 Feb 2027'), '');
  assert.equal(parseDate('soon'), '');
});

test('canonical URLs', () => {
  assert.equal(canonicalUrl('HTTPS://Example.com:443/a/b/?utm_campaign=1&z=2&a=1#frag'), 'https://example.com/a/b?a=1&z=2');
});

test('SSRF guards', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '0.0.0.0', '::1', 'fd00::1', '::ffff:10.0.0.1', '100.64.0.1']) assert.ok(isPrivateAddress(ip), ip);
  for (const ip of ['8.8.8.8', '130.225.0.1']) assert.ok(!isPrivateAddress(ip), ip);
  for (const u of ['ftp://x.com', 'http://localhost/a', 'http://127.0.0.1/', 'http://[::1]/', 'http://user:pw@example.com/', 'https://example.com:8443/', 'http://intranet/', 'file:///etc/passwd', 'http://192.168.0.1/'])
    assert.ok(urlProblem(u), u);
  assert.equal(urlProblem('https://www.dtu.dk/jobs'), '');
});

test('category guesses', () => {
  assert.equal(guessCategory('Marie Curie fellowship'), 'Fellowship');
  assert.equal(guessCategory('Summer internship'), 'Internship');
  assert.equal(guessCategory('Research Assistant in energy storage'), 'Research job');
});

test('EURAXESS-style labelled fields, label and value on separate lines', async () => {
  const { extractFromHtml } = await import('../shared/extract-core.mjs');
  const html = `<html><head><title>PhD Student in materials | EURAXESS</title><meta property="og:site_name" content="EURAXESS"></head><body><main>
  <h1>PhD Student in materials</h1><h2>Job Information</h2>
  <div class="field"><div class="label">Organisation/Company</div><div class="value">Warsaw University of Technology</div></div>
  <div class="field"><div class="label">Research Field</div><div class="value">Engineering » Materials engineering</div></div>
  <div class="field"><div class="label">Application Deadline</div><div class="value"><time datetime="2024-08-28T14:00:00Z">28 Aug 2024 - 16:00 (Europe/Warsaw)</time></div></div>
  <div class="field"><div class="label">Country</div><div class="value">Poland</div></div>
  <p><strong>Positions</strong>: PhD Positions</p></main></body></html>`;
  const r = extractFromHtml(html, 'https://euraxess.ec.europa.eu/jobs/260479');
  assert.equal(r.fields.deadline, '2024-08-28');
  assert.equal(r.fields.deadline_type, 'fixed');
  assert.equal(r.fields.institution, 'Warsaw University of Technology');
  assert.equal(r.fields.country, 'Poland');
  assert.equal(r.fields.category, 'PhD');
  const inline = extractFromHtml('<body><p><b>Application Deadline</b>: 5 Jul 2024 - 23:59 (Europe/Madrid)</p></body>', 'https://x.org/a');
  assert.equal(inline.fields.deadline, '2024-07-05');
});
