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
  await page.getByRole('button',{name:'Enter stereo VR'}).tap();
  const prompt=page.getByText(/Look at the call button/).first();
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
  const output=require('node:path').join(__dirname,'..','.vr-local');
  assert.equal(await page.getByText(/CALL below the icons/).count(),2);
  await page.screenshot({path:output+'/hall-guide.png'});
  await turn(90);
  await until(p=>Math.abs(p.playerYawRad-Math.PI/2)<0.02);
  const start=pose;
  for (const key of ['s','w','d','a','c','Enter','Space'])await page.keyboard.press(key);
  await page.waitForTimeout(1300);
  assert.equal(pose.playerXcm,start.playerXcm);
  assert.equal(pose.playerYcm,start.playerYcm);
  assert.equal(pose.phase,'lobby');
  await prompt.waitFor({timeout:4000});
  console.log('PASS head tracking turns 90 degrees and controller keys cannot move or confirm');
  const tilt=Math.atan2(60,pose.playerEyeHeightM*100)*180/Math.PI;
  await page.evaluate(beta=>window.dispatchEvent(Object.assign(
    new Event('deviceorientation'),{alpha:90,beta,gamma:0})),tilt);
  await until(p=>Math.abs(p.playerXcm-start.playerXcm+60)<3);
  await page.waitForTimeout(1800);
  assert.ok(Math.abs(pose.playerXcm-start.playerXcm+60)<3);
  assert.equal(pose.phase,'lobby');
  console.log('PASS stationary floor gaze moves once in the lobby');
  // Standard cabin, CALL below the three lobby icons.
  const dx=pose.playerXcm-159, dy=-18.5-pose.playerYcm;
  await page.evaluate(([alpha,beta])=>window.dispatchEvent(Object.assign(
    new Event('deviceorientation'),{alpha,beta,gamma:0})),[
    Math.atan2(dx,dy)*180/Math.PI,
    Math.atan2(Math.hypot(dx,dy),pose.playerEyeHeightM*100-102.2)*180/Math.PI,
  ]);
  await page.getByText('Call Elevator Down',{exact:true}).first().waitFor({timeout:6000});
  await page.screenshot({path:output+'/hall-locked.png'});
  await until(p=>p.phase!=='lobby');
  console.log('PASS hall call by gaze');
}
run().catch(e=>{console.error(e.message,e.cause?.code);process.exitCode=1;}).finally(()=>browser?.close());
