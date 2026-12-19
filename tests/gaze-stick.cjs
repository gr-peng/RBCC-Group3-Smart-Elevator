const {chromium,webkit}=require(process.env.PW_MODULE || 'playwright');
const assert=require('node:assert/strict');
const dir=require('node:path').join(__dirname,'..','.vr-local');
let browser,phone,pose;
async function run(){
  const conf=await (await fetch('http://127.0.0.1:5173/connect-info')).json();
  browser=process.env.USE_WEBKIT ? await webkit.launch({headless:true}) :
    await chromium.launch({headless:true,executablePath:process.env.CHROME,args:['--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader','--no-proxy-server']});
  phone=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true,ignoreHTTPSErrors:true});
  const sent=[],errors=[];
  phone.on('pageerror',e=>errors.push(e.message));
  phone.on('websocket',ws=>{
    if(ws.url().includes('/ws/relay'))ws.on('framesent',e=>{
      const x=JSON.parse(String(e.payload));
      if(x.type==='device_telemetry')pose=x.telemetry;
    });
    if(ws.url().includes('/ws/session/'))ws.on('framesent',e=>sent.push(JSON.parse(String(e.payload))));
  });
  await phone.addInitScript(()=>{
    const orientation=window.DeviceOrientationEvent || (window.DeviceOrientationEvent=class{});
    Object.defineProperty(orientation,'requestPermission',{configurable:true,value:async()=>'granted'});
  });
  await phone.goto(conf.secure,{waitUntil:'domcontentloaded'});
  await phone.getByRole('button',{name:'Enter stereo VR'}).tap();
  await phone.locator('[data-eye]').first().waitFor({state:'attached'});
  const wait=ms=>phone.waitForTimeout(ms);
  let facing=0;
  const turn=(yaw,tilt)=>phone.evaluate(([yaw,tilt])=>{
    // Simulate a phone rotated into the headset, including its screen rotation.
    const angle=screen.orientation?.angle ?? window.orientation ?? 0;
    const side=angle===90 ? 1 : angle===270 || angle===-90 ? -1 : 0;
    const rotation=side ? {alpha:yaw+side*90,beta:0,gamma:-side*tilt} : {alpha:yaw,beta:tilt,gamma:0};
    window.dispatchEvent(Object.assign(new Event('deviceorientation'),rotation));
  },[yaw+facing,tilt]);
  const until=async (condition,desc)=>{
    for(let i=0;i<100;i++){
      if(pose && condition())return;
      await wait(120);
    }
    throw Error('Missing '+desc);
  };
  const aim=(x,y,height=0)=>{
    const dx=pose.playerXcm-x,dy=y-pose.playerYcm;
    return turn(Math.atan2(dx,dy)*180/Math.PI, Math.atan2(Math.hypot(dx,dy),pose.playerEyeHeightM*100-height)*180/Math.PI);
  };
  for(let i=0;i<70;i++){
    await turn(0,90);
    await wait(160);
    if(pose?.mode==='mobile-vr-stereo' && !(await phone.getByText('Waiting for motion').count()))break;
  }
  await wait(600);
  const cue=async text=>phone.getByText(text).first().waitFor({timeout:40000});
  await until(()=>pose.vr?.practiceSpot,'intro ring');
  const spot=pose.vr.practiceSpot;
  assert.deepEqual(spot,[pose.playerXcm+100,pose.playerYcm+35]);
  assert.equal(await phone.getByText(/Look down to your right/).count(),2);
  await phone.screenshot({path:dir+'/intro-start.png'});
  await aim(...spot);
  await cue(/^Move Here$/);
  await phone.screenshot({path:dir+'/intro-ring.png'});
  await until(()=>Math.hypot(pose.playerXcm-spot[0],pose.playerYcm-spot[1])<2,'walk to intro ring');
  assert.ok(!pose.vr?.practiceSpot);
  await turn(0,90);
  console.log('PASS first lobby practice ring, one-second gaze walk and dismissal');
  await cue(/Look at button 1/);
  await until(()=>pose.playerInCabin,'boarding');
  assert.equal(sent.filter(x=>x.event==='hall_request').length,1);
  assert.equal(await phone.locator('[data-ride-choice]').count(),0);
  await phone.keyboard.press('d');
  await phone.keyboard.press('c');
  await wait(500);
  assert.equal(sent.filter(x=>x.pressed_floor===1).length,0);
  await phone.screenshot({path:dir+'/gaze-guide.png'});
  await aim(90,25);
  await cue(/^Move Here$/);
  await turn(0,90);
  await wait(1200);
  assert.notEqual(pose.playerYcm,25,'looking away must cancel the move');
  await aim(90,25);
  await until(()=>pose.playerYcm===25,'floor dwell moves to requested point');
  await wait(1500);
  assert.equal(pose.playerYcm,25,'stationary gaze must not repeat');
  console.log('PASS floor movement and cancellation');
  const panel=()=>aim(206.3,39.6,103.5);
  await panel();
  await cue(/^Floor 1$/);
  await turn(0,90);
  await wait(1300);
  assert.equal(sent.filter(x=>x.pressed_floor===1).length,0);
  await panel();
  await cue(/^Floor 1$/);
  await phone.screenshot({path:dir+'/gaze-one.png'});
  await until(()=>pose.phase==='riding','floor selection');
  assert.equal(sent.filter(x=>x.pressed_floor===1).length,1);
  console.log('PASS gaze only, cancellation and single floor press');
  await turn(0,90);
  await cue(/Look at your new ring/);
  await until(()=>pose.shiftAssignments.some(a=>a.rider_id==='player'),'shift');
  await aim(...pose.shiftAssignments.find(a=>a.rider_id==='player').to_xy);
  await cue(/Move to Ring/);
  await phone.locator('[data-ride-end]').first().waitFor({timeout:50000});
  const end=Date.now();
  assert.match(await phone.locator('[data-ride-end]').first().innerText(),/Next in 3s/);
  await phone.locator('[data-ride-end]').first().waitFor({state:'hidden',timeout:8000});
  const elapsed=Date.now()-end;
  assert.ok(elapsed>2400 && elapsed<7000,'unexpected transition '+elapsed);
  console.log('Debrief duration',elapsed);
  await phone.locator('[data-step="-1"][data-ready="yes"]').first().waitFor({timeout:30000});
  assert.equal(await phone.getByText(/Look down to your right/).count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS automatic next ride after a gaze shift');
}
run().catch(async e=>{
  console.error(e.message,pose?.liftType,pose?.playerEyeHeightM,pose && [pose.phase,pose.playerXcm,pose.playerYcm,pose.playerYawRad,pose.playerPitchRad]);
  if(phone){console.log((await phone.locator('body').innerText()).slice(0,440));await phone.screenshot({path:dir+'/gaze-check.png'}).catch(()=>{});}
  process.exitCode=1;
}).finally(()=>browser?.close());
