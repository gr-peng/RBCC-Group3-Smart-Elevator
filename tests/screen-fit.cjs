const { webkit } = require(process.env.PW_MODULE || 'playwright');
const assert = require('node:assert/strict');
const dir = require('node:path').join(__dirname, '..', '.vr-local');

async function check(browser, url, width, height, label) {
  // iOS can keep screen dimensions in portrait while the viewport rotates.
  const phone = await browser.newPage({
    screen: { width: height, height: width }, viewport: { width: height, height: width },
    deviceScaleFactor: 3, isMobile: true, hasTouch: true,
  });
  const errors = [];
  phone.on('pageerror', e => errors.push(e.message));
  await phone.goto(url, { waitUntil: 'domcontentloaded' });
  const fit = phone.getByLabel('Screen fit');
  const enter = phone.getByRole('button', {name: 'Enter stereo VR'});
  await enter.waitFor();
  assert.equal(await fit.locator('option:checked').innerText(), 'Auto · ' + label);
  await phone.setViewportSize({width, height});
  await phone.screenshot({path: dir+'/fit-start-'+width+'.png', scale:'css'});
  await enter.tap();
  const eyes = phone.locator('[data-eye]');
  await eyes.first().waitFor({state:'attached'});
  const spacing = () => eyes.evaluateAll(nodes => {
    const centers = nodes.map(node => {
      const r = node.getBoundingClientRect();
      return r.left + r.width / 2;
    });
    return centers[1] - centers[0];
  });
  await phone.waitForTimeout(1800);
  assert.ok(Math.abs(await spacing() - 454.48) < .1, 'HUD centers match reference');
  const png = await phone.screenshot({path: dir+'/fit-'+width+'.png', scale:'css'});
  // Measure both vignette centers on the actual composited frame, ignoring the divider.
  const centers = await phone.evaluate(async src => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const canvas = document.createElement('canvas');
    const w = canvas.width = img.width, h = canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img,0,0);
    const pixels = ctx.getImageData(0,h/2-8,w,16).data;
    return [0,1].map(eye => {
      const lit = [];
      for (let x=eye*w/2+4; x<(eye+1)*w/2-4; x++) {
        for (let y=0; y<16; y++) {
          const i=4*(x+y*w);
          if (pixels[i]+pixels[i+1]+pixels[i+2]>6) {lit.push(x);break;}
        }
      }
      return (lit[0]+lit.at(-1)+1)/2;
    });
  }, 'data:image/png;base64,'+png.toString('base64'));
  console.log(label, 'image centers', centers, 'HUD spacing', await spacing());
  assert.ok(Math.abs(centers[1]-centers[0]-454.48)<4);
  if (width === 932) {
    const toggle = () => phone.evaluate(() => window.dispatchEvent(
      Object.assign(new Event('touchstart',{cancelable:true}),{touches:[{},{}]})));
    await toggle();
    await fit.selectOption('17');
    await toggle();
    await eyes.first().waitFor({state:'attached'});
    assert.ok(Math.abs(await spacing() - 484.64)<.1);
    await toggle();
    await fit.selectOption('14pm');
    await phone.getByRole('button',{name:'Gap −'}).tap();
    await toggle();
    await eyes.first().waitFor({state:'attached'});
    assert.ok(Math.abs(await spacing() - 452.295)<.1);
    await phone.reload({waitUntil:'domcontentloaded'});
    assert.equal(await fit.inputValue(),'14pm');
    assert.equal(await phone.evaluate(()=>localStorage.getItem('sm.vr.sep.14pm')),'3.5');
    await fit.selectOption('auto');
    assert.ok(await enter.isVisible());
  }
  assert.deepEqual(errors,[]);
  await phone.close();
}

async function main() {
  const {preview} = await (await fetch('http://127.0.0.1:5173/connect-info')).json();
  const browser = await webkit.launch({headless:true});
  try {
    await check(browser,preview,874,402,'iPhone 17');
    await check(browser,preview,932,430,'14 Pro Max');
  } finally { await browser.close(); }
}
main().catch(error => {console.error(error); process.exitCode=1;});
