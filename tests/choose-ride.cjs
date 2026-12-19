const {chromium,webkit}=require(process.env.PW_MODULE || 'playwright');
const assert=require('node:assert/strict');
const base='http://127.0.0.1:5173';
const dir=require('node:path').join(__dirname,'..','.vr-local');
let browser,phone;
async function run(){
  const conf=await (await fetch(base+'/connect-info')).json();
  browser=process.env.USE_WEBKIT ? await webkit.launch({headless:true}) :
    await chromium.launch({headless:true,executablePath:process.env.CHROME,args:['--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader','--no-proxy-server']});
  phone=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
  let calls=[],scenarios=[];
  phone.on('pageerror',e=>console.error(e.message));
  phone.on('request',r=>{if(r.url().endsWith('/api/ai/scenario'))scenarios.push(r.postDataJSON())});
  phone.on('websocket',w=>{
    if(w.url().includes('/ws/session/'))w.on('framesent',e=>{
      const x=JSON.parse(String(e.payload));if(x.event==='hall_request')calls.push(x);
    });
  });
  await phone.goto(conf.preview,{waitUntil:'domcontentloaded'});
  const press=k=>phone.keyboard.press(k);
  const flick=async k=>{await press(k);await press('c');};
  await phone.locator('[data-stick-status]').waitFor({timeout:25000});
  await phone.screenshot({path:dir+'/landscape.png'});
  await flick('a');
  await phone.locator('[data-ride-prompt]').first().waitFor({timeout:20000});
  await phone.waitForTimeout(1500);
  await phone.screenshot({path:dir+'/start-view.png'});
  await press('d');
  const t=Date.now();
  await phone.waitForTimeout(2300);
  assert.equal(calls.length,1);
  assert.equal(await phone.locator('[data-ride-hold]').count(),0);
  assert.doesNotMatch(await phone.locator('body').innerText(),/hold .*choose/i);
  assert.equal(await phone.locator('[data-ride-choice]').count(),0);
  await phone.locator('[data-ride-choice="15"]').first().waitFor({timeout:7500});
  assert.ok(Date.now()-t>=4800);
  await press('c');
  await phone.waitForTimeout(300);
  await flick('d');
  await phone.locator('[data-ride-choice="14"]').first().waitFor();
  await flick('a');
  await phone.locator('[data-ride-choice="15"]').first().waitFor();
  await phone.screenshot({path:dir+'/choose.png'});
  assert.equal(calls.length,1);
  await phone.locator('[data-ride-choice]').first().waitFor({state:'hidden',timeout:9500});
  await phone.waitForTimeout(2200);
  assert.equal(scenarios.at(-1).mission,'jev_adaptive_75');
  assert.equal(calls.filter(r=>r.mission==='vienna_door_hog').length,1);
  console.log('PASS auto-board once, 5-second hold without a banner, wrap to ride 16 and launch JEV',scenarios);
}
run().catch(async e=>{console.error(e.message);if(phone)console.log((await phone.locator('body').innerText()).slice(0,460));process.exitCode=1;}).finally(()=>browser?.close());
