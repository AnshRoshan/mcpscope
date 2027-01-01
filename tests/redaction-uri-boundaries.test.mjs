import {test} from 'node:test';
import assert from 'node:assert/strict';
import {redactText} from '../src/lib/redaction.mjs';

test('credential-bearing URI masks all path and query after a legal literal apostrophe',()=>{
  const uri="https://fixture:SYNTHETIC_URI_USERINFO@fixture.invalid/team/O'Brien/SYNTHETIC_URI_PATH?token=SYNTHETIC_URI_QUERY#SYNTHETIC_URI_FRAGMENT";
  // This is a valid URL; parse locally, no connection.
  const parsed=new URL(uri);
  assert.equal(parsed.hostname,'fixture.invalid');
  assert.match(parsed.pathname,/O'Brien/);
  const masked=redactText("before "+uri+" after");
  assert.equal(masked,"before [REDACTED] after");
  assert.ok(!masked.includes('SYNTHETIC_URI_'));
});

test('literal apostrophe in credential-bearing URI query cannot expose remaining sensitive fields',()=>{
  const uri="postgresql://fixture:SYNTHETIC_DB_USERINFO@fixture.invalid/db?label=O'Brien&token=SYNTHETIC_DB_REMAINDER";
  assert.equal(new URL(uri).hostname,'fixture.invalid');
  assert.equal(redactText(uri),'[REDACTED]');
});

test('ordinary apostrophe prose and ordinary URL unchanged; multiple credential URIs remain separated',()=>{
  const safe="O'Brien's fixture needs https://fixture.invalid/report/O'Brien";
  assert.equal(redactText(safe),safe);
  const urls="https://fixture:fake@fixture.invalid/A'B?value=SYNTHETIC_ONE https://fixture:fake@fixture.invalid/C'D?value=SYNTHETIC_TWO";
  assert.equal(redactText(urls),'[REDACTED] [REDACTED]');
});

test('known URL query credential keys are masked before output truncation, including encoded names',()=>{
 for(const key of ['access_token','API_KEY','api%5Fkey','%63lientSecret','refreshToken','password']){
  const uri="https://fixture.invalid/O'Brien?view=public&"+key+'=SYNTHETIC_QUERY_VALUE#SYNTHETIC_FRAGMENT';
  assert.equal(redactText(uri),'[REDACTED]');
  assert.equal(redactText('before '+uri+' after'),'before [REDACTED] after');
 }
 const safe='https://fixture.invalid/?not_token=abc&token_count=5#token=fragment';
 assert.equal(redactText(safe),safe);
 assert.equal(redactText('https://fixture.invalid/?%ZZ=ordinary'),'https://fixture.invalid/?%ZZ=ordinary');
 assert.equal(redactText('ordinary access_token=example prose'),'ordinary access_token=example prose');
});
