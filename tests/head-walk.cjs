const {chromium,webkit}=require(process.env.PW_MODULE || 'playwright');
const assert=require('node:assert/strict');
const base='http://127.0.0.1:5173';
let browser;
async function run(){
  const conf=await (await fetch(base+'/connect-info')).json();
  browser=process.env.USE_WEBKIT ? await webkit.launch({headless:true}) :
    await chromium.launch({headless:true,executablePath:process.env.CHROME,args:['--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader','--no-proxy-server']});
  const page=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true,ignoreHTTPSErrors:true});
  let pose;
  page.on('websocket', ws=>{
    if(!ws.url().includes('/ws/relay'))return;
    ws.on('framesent',e=>{
      const x=JSON.parse(String(e.payload));
      if(x.type==='device_telemetry')pose=x.telemetry;
    });
  });
  page.on('pageerror',e=>console.log(e.message));
  await page.addInitScript(()=>{
    const Orientation=window.DeviceOrientationEvent || (window.DeviceOrientationEvent=class{});
    Object.defineProperty(Orientation,'requestPermission',{configurable:true,value:async()=>{
      window.motionRequested=true;
      return 'granted';
    }});
  });
  // Use a manual boarding ride for the hall walking test.
  assert.ok((await page.request.get(conf.secure)).ok());
  await page.goto(new URL(conf.game.replace('mission=s1','mission=clear'),conf.secure).href,{waitUntil:'domcontentloaded'});
  await page.locator('[data-stick-status]').waitFor({timeout:25000});
  const send=async(letter)=>page.keyboard.press(letter);
  const iosText=letter=>page.evaluate(data=>{
    const receiver=document.activeElement;
    if(!(receiver instanceof HTMLInputElement))throw Error('SC-B03 is not focused');
    receiver.value=data;
    receiver.dispatchEvent(new InputEvent('input',{inputType:'insertText',data,bubbles:true}));
    if(receiver.value)throw Error('Unexpected pending text');
  },letter);
  await iosText('w');
  await page.getByText('Back ↓',{exact:true}).waitFor({timeout:6000});
  await iosText('c');
  await page.getByText('Back W → C',{exact:true}).waitFor({timeout:6000});
  for(const [k,dir] of [['s','Forward ↑'],['w','Back ↓']]){
    await send(k);
    await page.getByText(dir,{exact:true}).waitFor({timeout:6000});
    await send('c');
    await page.getByText('Centered · Stopped',{exact:true}).waitFor({timeout:6000});
  }
  await iosText('d');
  const prompt=page.getByText('Flick left or right · Call lift',{exact:true}).first();
  await prompt.waitFor({timeout:15000});
  assert.ok(await page.evaluate(()=>window.motionRequested));
  async function until(test) {
    for(let i=0;i<40;i++){
      if(pose && test(pose))return;
      await page.waitForTimeout(200);
    }
    throw Error('No expected pose '+[pose?.playerXcm,pose?.playerYcm,pose?.playerYawRad,pose?.phase]);
  }
  const turn=angle=>page.evaluate(alpha=>window.dispatchEvent(Object.assign(new Event('deviceorientation'),{alpha,beta:90,gamma:0})),angle);
  // Real phones send a continuous stream. The WebGL scene may still be loading
  // when the DOM prompt first becomes visible.
  for(let i=0;i<70;i++){
    await turn(0);
    await page.waitForTimeout(160);
    if(!(await page.getByText('Waiting for motion').count()))break;
  }
  console.log('Initial sensor state', (await page.locator('body').innerText()).slice(0,170));
  await until(p=>p.phase==='lobby' && p.playerYawRad===0);
  await page.waitForTimeout(650);
  await turn(90);
  await until(p=>Math.abs(p.playerYawRad-Math.PI/2)<0.02);
  await iosText('c');
  const start=pose;
  await iosText('s');
  await until(p=>p.playerXcm<start.playerXcm-8);
  await iosText('c');
  await page.waitForTimeout(700);
  const stopped=pose;
  await page.waitForTimeout(650);
  assert.equal(stopped.playerXcm,pose.playerXcm);
  assert.equal(start.playerYcm,pose.playerYcm);
  assert.equal(start.playerYawRad,pose.playerYawRad);
  await prompt.waitFor({timeout:4000});
  console.log('PASS four directions, 90 degree turn, forward moved only along X, neutral stops',start.playerXcm,pose.playerXcm,pose.playerYcm,pose.playerYawRad);
  await iosText('a');
  await iosText('c');
  await page.getByText('Flick left or right · Step into your spot').first().waitFor({timeout:25000});
  console.log('PASS enter and confirm without pointing');
}
run().catch(e=>{console.error(e.message,e.cause?.code);process.exitCode=1;}).finally(()=>browser?.close());
