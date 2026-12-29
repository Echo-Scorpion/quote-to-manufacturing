import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { explain, replay } from '../index.mjs';

const read = async path => JSON.parse(await readFile(path + '/input.json','utf8'));

export async function checkReview({page, width, shot, button, errors}) {
  await page.goto(pathToFileURL('review.html').href);
  const select = n => page.getByLabel('Example',{exact:true}).selectOption(String(n));
  const check = async (text) => {
    assert.deepEqual(errors, []);
    await page.getByText(text, { exact:true }).first().waitFor();
  };
  const upload = value => page.locator('input[type=file]').setInputFiles({
    name:'sample.json',mimeType:'application/json',
    buffer:Buffer.from(typeof value === 'string' ? value : JSON.stringify(value))
  });
  async function downloaded() {
    const [file] = await Promise.all([page.waitForEvent('download'),button('Save report').click()]);
    const result = JSON.parse(await readFile(await file.path(),'utf8'));
    await file.delete();
    return result;
  }
  await check('Part changed');
  await check('RAIL-B  ×  1');
  await check('RAIL-A  ×  1');
  await shot('review');
  assert(await page.locator('.sheet').first().evaluate(n => n.scrollWidth <= n.clientWidth));
  await button('Dealer').press('Enter');
  await check('Confirm the selected part or request a change.');
  await button('Production planner').click();
  await check('Restore the accepted part or refer the substitution for review.');
  assert.deepEqual(await downloaded(),explain(await read('examples/02-same-price-swap')));
  const statuses = ['review','match','review','review','review','review','review','match','match','match','complete'];
  for (let n = 1; n < statuses.length; n++) {
    await select(n);
    const state = await page.locator('.overview .pill').innerText();
    assert.equal(state.toLowerCase(),statuses[n]);
    if (n === 8) {
      await check('Characteristics');
      await check('620 mm');
    }
    if (n === 9) {
      await check('Material trace');
      await check('CLIP × 6 ea');
      assert(await page.locator('.sheet').evaluateAll(rows => rows.every(n => n.scrollWidth <= n.clientWidth)));
      await shot('materials');
    }
  }
  await check('Rejected · Stale candidate');
  await page.getByLabel('Service record',{exact:true}).selectOption('0');
  await page.getByRole('table',{name:/Service record /}).first().waitFor();
  assert.equal(await page.getByRole('table',{name:/Service record /}).count(),2);
  assert.deepEqual(await downloaded(), await replay(await read('samples/history')));
  await shot('history');
  const misplaced = await read('samples/history');
  misplaced.events.at(-1).items[0].serial='S-99';
  await upload(misplaced);
  await page.getByLabel('Service record',{exact:true}).selectOption('1');
  await check('Inspection outside the release · brake');
  await check('This serial was observed in a stage with no committed copy for it. Check the inspection and receipt.');
  assert.equal(await page.getByRole('table',{name:/Service record /}).count(),0);
  await shot('misplaced');
  await select(11);
  await check('Complete with deviation');
  await check('External decision history');
  await check('Substitution');
  await check('variance-2');
  await page.getByLabel('Service record',{exact:true}).selectOption('0');
  await check('Recorded with deviation');
  await check('Recorded deviation variance-2 · H-01 to H-02');
  await check('width · 62 cm');
  await check('width · 620 mm');
  await check('H-01');
  await check('H-02');
  await shot('cabinet');
  const packet = await read('examples/01-one-order-two-documents');
  packet.quote.id = '<img src=x onerror=alert(1)>';
  packet.builds[0].quote = packet.quote.id;
  await upload(packet);
  await check('Quote ' + packet.quote.id);
  assert.equal(await page.locator('img').count(),0);
  await upload('{"a":1,"a":2}');
  await check('Unable to compare');
  assert.equal(await button('Save report').count(),0);
  assert.equal(await page.locator('.overview').count(),0);
  await select(0);
  await check('Part changed');
  const plan = await read('samples/rail-plan');
  plan.snapshot.engineering.documents[0].content += ' changed';
  await upload(plan);
  await check('Stale');
  await check('No material links to show.');
  const cabinet = await read('samples/cabinet');
  delete cabinet.builds[0].items[0].attributes.width;
  await upload(cabinet);
  await check('Missing characteristic');
  await check('Incomplete');
  assert.deepEqual(errors, []);
  console.log('Review UI ' + width + 'px passed, including local import, malformed and stale evidence, report equivalence and service lookup.');
}
