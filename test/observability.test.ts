// Privacy filters of Sentry and PostHog (src/lib/observability). Rodar: npm test
import assert from 'node:assert/strict';
import { roundSeconds } from '../src/lib/observability/events.ts';
import {
  appEnvFrom,
  keepBreadcrumb,
  normalizePath,
  redactText,
  scrubLog,
  scrubPosthogEvent,
  scrubSentryEvent,
  scrubSpan,
} from '../src/lib/observability/privacy.ts';
import { shouldFireTest } from '../src/lib/observability/test-trigger.ts';

// Telas viram caminhos sem id.
assert.equal(normalizePath('https://sonata.ponto.club/p/k3J9_aQ2x?c=all#t=10'), '/p/:id');
assert.equal(normalizePath('/recorder'), '/recorder');
assert.equal(normalizePath(''), '/');

// Texto livre: links, e-mails e tokens somem.
const red = redactText('falhou https://youtu.be/abc?si=x para a@b.com token Zx8kL0pQ7rT2vW9yA1bC3dE5');
for (const bad of ['youtu.be', 'a@b.com', 'Zx8kL0pQ7rT2vW9yA1bC3dE5']) assert.ok(!red.includes(bad), bad);

// Evento do Sentry: sem usuário, request, extra, breadcrumbs de console nem contexto do app.
const ev = scrubSentryEvent({
  user: { id: 'x', ip_address: '1.2.3.4' },
  request: { url: 'https://sonata.ponto.club/?obs-test=1' },
  extra: { projectName: 'Ave Maria' },
  exception: { values: [{ type: 'Error', value: 'cannot save /var/mobile/Containers/Data/take Ave Maria https://x.y/a', stacktrace: { frames: [{ filename: 'app.js?v=1', vars: { title: 'Ave Maria' } }] } }] },
  breadcrumbs: [{ category: 'console', message: 'Ave Maria' }, { category: 'ui.input', message: 'typed' }],
  contexts: { browser: { name: 'Safari' }, state: { title: 'Ave Maria' } },
}) as Record<string, unknown>;
const json = JSON.stringify(ev);
assert.ok(!json.includes('1.2.3.4') && !json.includes('x.y/a') && !json.includes('"Ave Maria"'), json);
assert.ok(!('user' in ev) && !('request' in ev) && !('extra' in ev));
assert.deepEqual(ev.breadcrumbs, []);
assert.deepEqual(ev.contexts, { browser: { name: 'Safari' } });
assert.equal(keepBreadcrumb({ category: 'console' }), false);
assert.equal(keepBreadcrumb({ category: 'navigation' }), true);

// Spans e logs.
assert.equal(scrubSpan({ name: 'GET https://a.b/c/abc123def?x=1', attributes: {} }).name, 'GET /c/:id');
assert.ok(!JSON.stringify(scrubLog({ message: 'x https://youtu.be/zz', attributes: { u: 'https://youtu.be/zz' } })).includes('youtu.be'));

// PostHog: sem IP, texto de elemento, UTM nem $set.
const ph = scrubPosthogEvent({
  event: '$pageview',
  properties: { $current_url: 'https://sonata.ponto.club/p/abc123?c=1', $ip: '1.2.3.4', $el_text: 'Ave Maria', utm_source: 'x', $browser: 'Safari' },
  $set: { email: 'a@b.com' },
});
assert.deepEqual(ph?.properties, { $current_url: '/p/:id', $browser: 'Safari' });
assert.ok(ph && !('$set' in ph));
assert.equal(scrubPosthogEvent(null), null);

// Ambiente, duração e gatilho de teste.
assert.equal(appEnvFrom('production'), 'production');
assert.equal(appEnvFrom(undefined), 'preview');
assert.equal(roundSeconds(12_400), 12);
assert.equal(roundSeconds(-1), 0);
assert.equal(roundSeconds(9e9), 3600);
assert.equal(shouldFireTest('?obs-test=1', 'preview'), true);
assert.equal(shouldFireTest('?obs-test=1', 'production'), false);

console.log('observabilidade: filtros de privacidade passaram');
