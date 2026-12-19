// Run against the current web build. Two independent loopback relays stand in for two PCs.
const { webkit } = require(process.env.PW_MODULE || 'playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.join(__dirname, '..', 'web');
const servers = [];

async function main() {
  process.env.HTTP_ONLY = '1';
  const { preview } = await import('../web/node_modules/vite/dist/node/index.js');
  const browser = await webkit.launch({headless:true});
  const errors = [];
  async function station(width, height, model) {
    const server = await preview({root, logLevel:'silent', preview:{host:'127.0.0.1',port:0}});
    servers.push(server);
    const base = 'http://127.0.0.1:' + server.httpServer.address().port;
    const admin = await browser.newPage({viewport:{width:1536,height:864}});
    admin.on('pageerror', e => errors.push(e.message));
    await admin.goto(base+'/admin',{waitUntil:'domcontentloaded'});
    const group = admin.getByRole('group',{name:'Headset gap'});
    const minus = group.getByRole('button',{name:'Gap −'});
    const plus = group.getByRole('button',{name:'Gap +'});
    await group.waitFor();
    assert.ok(await minus.isDisabled());
    const connect = async () => {
      const phone = await browser.newPage({viewport:{width,height},deviceScaleFactor:3,isMobile:true,hasTouch:true});
      phone.on('pageerror', e => errors.push(e.message));
      await phone.goto(base+'/vr?iphone=1&backend=local',{waitUntil:'domcontentloaded'});
      await group.getByText(model,{exact:true}).waitFor();
      return phone;
    };
    const phone = await connect();
    const expectGap = n => group.getByText(n.toFixed(1)+'%',{exact:true}).waitFor({timeout:15000});
    await expectGap(4);
    return {admin,phone,group,plus,minus,connect,expectGap,base};
  }
  try {
    const a = await station(932,430,'14 Pro Max');
    const b = await station(874,402,'iPhone 17');
    assert.notEqual(a.base,b.base);
    const enter = page => page.getByRole('button',{name:'Enter stereo VR'}).tap();
    const spacing = page => page.locator('[data-eye]').evaluateAll(eyes => {
      const centers = eyes.map(eye => {const r=eye.getBoundingClientRect();return r.x+r.width/2;});
      return centers[1]-centers[0];
    });
    await enter(a.phone);
    await a.phone.locator('[data-eye]').first().waitFor({state:'attached'});
    const before = await spacing(a.phone);
    await Promise.all([a.minus.dblclick(), b.plus.click()]);
    await a.expectGap(3);
    await b.expectGap(4.5);
    assert.ok(Math.abs(before - await spacing(a.phone) - 4.37)<.1);
    await a.group.locator('..').screenshot({path:path.join(root,'../.vr-local/admin-gap.png')});
    console.log('PASS independent PC relays, rapid steps and live stereo movement');
    await b.phone.reload({waitUntil:'domcontentloaded'});
    await b.admin.reload({waitUntil:'domcontentloaded'});
    await b.expectGap(4.5);
    const fit = b.phone.getByLabel('Screen fit');
    await fit.selectOption('14pm');
    await b.expectGap(4);
    await b.minus.click();
    await b.expectGap(3.5);
    await fit.selectOption('auto');
    await b.expectGap(4.5);
    await a.expectGap(3);
    assert.equal(await b.phone.evaluate(()=>localStorage.getItem('sm.vr.sep.17')),'4.5');
    assert.equal(await b.phone.evaluate(()=>localStorage.getItem('sm.vr.sep.14pm')),'3.5');
    console.log('PASS reload, per-model storage and profile switching');
    await a.phone.close();
    await a.group.getByText('No VR').waitFor();
    await a.admin.reload({waitUntil:'domcontentloaded'});
    const fresh = await a.connect();
    await a.expectGap(3);
    await fresh.waitForFunction(()=>localStorage.getItem('sm.vr.sep.14pm')==='3');
    await b.expectGap(4.5);
    assert.deepEqual(errors,[]);
    console.log('PASS fresh browser receives matching local admin backup');
  } finally {
    await browser.close();
    for(const server of servers) await server.close();
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
