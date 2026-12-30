import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const require = createRequire(process.cwd() + '/package.json');
const WebSocket = require('ws');
const base = new URL(process.env.PHASE1B_APP_URL).origin;
assert.match(base,/^http:\/\/127\.0\.0\.1:[0-9]+$/);
const { createClient } = require('@supabase/supabase-js');
assert.match(process.env.PHASE1B_SUPABASE_URL,/^http:\/\/127\.0\.0\.1:[0-9]+$/);
const client = createClient(process.env.PHASE1B_SUPABASE_URL, process.env.PHASE1B_SUPABASE_ANON_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});
const result = await client.auth.signUp({
  email: `phase1b-browser-${randomUUID()}@example.test`, password: `Test!${randomUUID()}`,
});
assert.ok(!result.error && result.data.session, 'Could not create the synthetic recruiter.');
const profile = await mkdtemp('/tmp/voice-recruiter-test-browser-');
const messages = [];
const consoleErrors = [];
const deniedRequests = [];
const db = process.env.PHASE1B_SUPABASE_URL;
const chrome = spawn(process.env.PHASE9_CHROME_BINARY ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', '--window-size=1440,1000', '--disable-background-networking', '--disable-sync', '--disable-component-update',
  '--disable-crash-reporter', '--disable-extensions', '--no-first-run', '--no-default-browser-check',
  '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost',
  '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1', '--user-data-dir=' + profile, 'about:blank',
], { stdio: 'ignore' });
let socket;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function wait(check, label) {
  const until = Date.now() + 30_000;
  while (Date.now() < until) {
    try {
      const value = await check();
      if (value) return value;
    } catch {}
    await delay(100);
  }
  throw new Error('Timed out waiting for ' + label);
}

try {
  const port = await wait(async () => Number((await readFile(profile + '/DevToolsActivePort', 'utf8')).split('\n')[0]), 'Chrome debug port');
  const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  socket = new WebSocket(targets.find(({ type }) => type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject); });
  let id = 0;
  const pending = new Map();
  socket.on('message', (data) => {
    const msg = JSON.parse(data);
    if (msg.id && pending.has(msg.id)) {
      const [resolve, reject] = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    }
    if (msg.method === 'Fetch.requestPaused') {
      const { requestId, request } = msg.params;
      const allowed = (request.url.startsWith(base + '/') || request.url.startsWith(db + '/')) || /^(data|blob):/.test(request.url);
      if (!allowed) deniedRequests.push(new URL(request.url).origin);
      void cdp(allowed ? 'Fetch.continueRequest' : 'Fetch.failRequest',
        allowed ? { requestId } : { requestId, errorReason: 'BlockedByClient' }).catch(() => {});
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      messages.push(msg.params.exceptionDetails.exception?.className ?? 'UnknownException');
    }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      const error = msg.params.args.map(({ value,description }) => value ?? description ?? '').join(' ');
      consoleErrors.push(/SyntaxError/.test(error) ? 'SyntaxError' : 'ConsoleError');
    }
  });

  function cdp(method, params = {}) {
    return new Promise((resolve, reject) => {
      pending.set(++id, [resolve, reject]);
      socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async function evaluate(expression) {
    const result = await cdp('Runtime.evaluate', { expression, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception.description);
    return result.result.value;
  }


  function see(text) {
    return wait(() => evaluate('document.body?.innerText.includes(' + JSON.stringify(text) + ')'), JSON.stringify(text));
  }

  async function click(text) {
    const label = JSON.stringify(text);
    const point = await wait(() => evaluate(`(() => {
      const label = ${label};
      const candidates = [...document.querySelectorAll('button,a,[role=option]')].filter(el =>
        !el.disabled && el.getClientRects().length && (el.textContent.trim() === label || el.getAttribute('aria-label') === label)
      );
      const el = candidates.at(-1);
      if (!el) return null;
      el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`), 'control ' + text);
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 });
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 });
  }

  async function field(selector, value) {
    await wait(() => evaluate(`!!document.querySelector(${JSON.stringify(selector)})`), selector);
    await evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype :
        el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', {bubbles: true}));
    })()`);
  }

  async function navigate(path) {
    const nav = await cdp('Page.navigate', { url: base + path });
    if (nav.errorText) throw new Error('Navigate: ' + nav.errorText);
    await wait(() => evaluate('location.pathname === ' + JSON.stringify(path) + ' && document.readyState !== "loading"'), path);
  }

  await cdp('Page.enable');
  await cdp('Runtime.enable');
  await cdp('Network.enable');
  await cdp('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await cdp('Page.addScriptToEvaluateOnNewDocument',{ source:`if (location.origin === ${JSON.stringify(base)} &&
    !sessionStorage.getItem('phase9-auth-initialized')) {
      sessionStorage.setItem('phase9-auth-initialized','true');
      localStorage.setItem('sb-127-auth-token',${JSON.stringify(JSON.stringify(result.data.session))});
    }` });
  await navigate('/auth');
  await wait(() => evaluate('location.pathname === "/dashboard"'),'recruiter dashboard');
  await navigate('/dashboard/create-interview');
  await field("input[placeholder^='e.g.']", 'Synthetic Voice Engineer');
  await field("textarea[placeholder='Enter the job description']", 'Verify queue alerts and investigate incidents with tests.');
  await field('select:nth-of-type(1)', '5 Min');
  await wait(() => evaluate("document.querySelectorAll('select').length >= 3"),'interview settings');
  await field('fieldset select', 'Junior');
  await field('input[type=number]', '20');
  await see('This configuration exceeds 5 Min');
  await field('input[type=number]', '2');
  await evaluate(`(() => {
    const input = document.querySelector('input[type=file]');
    const files = new DataTransfer();
    files.items.add(new File(['I verified queue alerts with regression tests in a class project. I compared timestamps while checking a synthetic incident.'], 'synthetic.txt',{ type:'text/plain' }));
    input.files = files.files;
    input.dispatchEvent(new Event('change',{ bubbles:true }));
  })()`);
  await see('Resume ready for preparation');
  await click('Technical');
  await click('Project-Based');
  await click('Generate Question');
  await see('Review interview questions');
  await see('Project-Based · Medium');
  await wait(() => evaluate("document.querySelectorAll('textarea').length === 2"),'two generated draft questions');
  await field('textarea', 'What is a basic example of verifying queue alerts with a regression test?');
  await field('label:nth-of-type(2) textarea', 'How would you investigate an incident and verify a timeline?');
  await click('Create Interview Link & Finish');
  await see('Your AI Interview is Ready!');
  await click('Create single-use invitation');
  await click('Prepare invitation email');
  await field("input[type=email]", 'synthetic@example.test');
  await click('Simulate delivery');
  await see('Simulated delivery complete.');
  const inviteURL = new URL(await wait(() => evaluate("document.querySelector('[aria-label=\"New invitation link\"]')?.value"),'first invitation link'));
  assert.equal(inviteURL.origin,base);
  const path = inviteURL.pathname;
  const interviewId = path.split('/').at(-1);
  await cdp('Page.navigate',{ url:inviteURL.href });
  await see('Redeem invitation');
  assert.ok(await evaluate('location.hash === ""'));
  await click('Redeem invitation');
  await see('Synthetic Voice Engineer');
  await wait(() => evaluate("!!document.querySelector('input[type=checkbox]')"),'consent');
  await evaluate("document.querySelector('input[type=checkbox]').click()");
  await click('Join Interview');
  await click('Start simulated call');
  await see('Interview in progress');
  await click('Simulate response');
  await see('Follow-up question');
  await navigate(path+'/start');
  await see('Follow-up question');
  await click('Next topic');
  await wait(() => evaluate("document.body.innerText.includes('1 of 2 topics covered')"),'second topic');
  await click('Simulate response');
  await click('Next topic');
  await click('End interview');
  await see('Observations are awaiting recruiter review.');
  await navigate('/scheduled-interview/'+interviewId+'/details');
  await click('Open observation review');
  await see('Candidate response captured.');
  const alternative = await wait(() => evaluate("document.querySelector('select')?.options[1]?.value"),'replacement evidence');
  await field('select',alternative);
  await click('Request revision');
  await see('Version 2');
  await click('Approve report');
  await see('Approved and published');
  const reply = await fetch(base+'/api/recruiter/interviews/'+interviewId,
    { headers:{ Authorization:'Bearer '+result.data.session.access_token } });
  const { interview } = await reply.json();
  assert.equal(interview.interview_results.length,1);
  assert.equal(interview.settings.questionCount,2);
  assert.ok(interview.interview_results[0].conversation_transcript.observations[0].turnId);
  await click('Create or open second round');
  await see('Synthetic Voice Engineer · Second round');
  await click('Create single-use invitation');
  const second = new URL(await wait(() => evaluate("document.querySelector('[aria-label=\"New invitation link\"]')?.value"),'second invitation link'));
  assert.notEqual(inviteURL.pathname,second.pathname);
  assert.notEqual(inviteURL.hash,second.hash);
  assert.deepEqual(messages,[]);
  assert.deepEqual(consoleErrors,[]);
  console.log(JSON.stringify({ suite:'chrome-phase9',workflows:1,recruiterAuth:true,generatedQuestions:2,
    publishedReports:1,reviewRevision:true,secondRound:true,mockEmail:true,jsExceptions:messages.length,
    consoleErrors:consoleErrors.length,blockedExternalRequests:deniedRequests.length }));
} catch (error) {
  if (messages.length || consoleErrors.length) console.log('Browser error categories:',[...messages,...consoleErrors]);
  console.error(error.message?.replace(/[a-f0-9-]{36}/gi,'{id}'));
  process.exitCode=1;
} finally {
  socket?.close();
  chrome.kill('SIGTERM');
  await new Promise((resolve)=>{ if (chrome.exitCode!==null) resolve(); else chrome.on('exit',resolve); });
  await rm(profile,{ recursive:true,force:true });
}
