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
  await phone.locator('[data-stick-status]').waitFor({timeout:25000});
  const press=k=>phone.keyboard.press(k);
  const flick=async k=>{await press(k);await press('c')};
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
    return turn(Math.atan2(dx,dy)*180/Math.PI, Math.atan2(Math.hypot(dx,dy),162-height)*180/Math.PI);
  };
  await flick('a');
  await phone.locator('[data-ride-prompt]').first().waitFor({timeout:20000});
  // The first launch boards on its own. Replay it to test manual hall controls.
  assert.equal(sent.filter(x=>x.event==='hall_request').length,1);
  await press('d');
  await phone.locator('[data-ride-choice="15"]').first().waitFor({timeout:8500});
  await press('c');
  await flick('a');
  await phone.locator('[data-ride-choice]').first().waitFor({state:'hidden',timeout:10000});
  await until(()=>pose.phase==='lobby' && pose.playerXcm===105,'manual replay');
  sent.length=0;
  for(let i=0;i<70;i++){
    await turn(0,90);
    await wait(160);
    if(pose?.mode==='mobile-vr-stereo' && !(await phone.getByText('Waiting for motion').count()))break;
  }
  await wait(600);
  const target=phone.locator('[data-gaze-target]');
  const calls=()=>sent.filter(x=>x.event==='hall_request').length;
  await aim(35,-105);
  await target.first().waitFor({timeout:5500});
  assert.equal(await target.count(),2);
  assert.equal((await target.first().innerText()).trim(),'Move Here');
  await wait(240);
  await phone.screenshot({path:dir+'/gaze-floor.png'});
  await until(()=>Math.abs(pose.playerXcm-35)<2,'lobby gaze move');
  await wait(2250);
  assert.ok(Math.abs(pose.playerXcm-35)<2,'Repeated movement under stationary gaze');
  console.log('PASS gaze walking, still head stops after one move');
  await press('w');
  await until(()=>pose.playerXcm>46,'stick after gaze');
  await press('c');
  await turn(0,90);
  await wait(900);
  const hall=()=>aim(194,-18.5,102.2);
  await hall();
  await target.first().waitFor({timeout:5000});
  assert.equal((await target.first().innerText()).trim(),'Call Elevator Down');
  await wait(240);
  await turn(0,90);
  await wait(1100);
  assert.equal(calls(),0);
  await hall();
  await target.first().waitFor({timeout:5000});
  await press('d');
  await wait(1400);
  assert.equal(calls(),0);
  assert.equal(await target.count(),0);
  await phone.locator('[data-ride-choice]').first().waitFor({timeout:8000});
  assert.equal(calls(),0);
  console.log('PASS looking away cancels. Holding the stick for ride selection suspends gaze');
  await press('c');
  await flick('a');
  // Deliberately face away during the countdown and keep the device still
  // across the same-scenario restart. No new sensor event should be needed.
  await turn(66,90);
  await until(()=>Math.abs(pose.playerYawRad-66*Math.PI/180)<0.02,'turn before replay');
  await phone.locator('[data-ride-choice]').first().waitFor({state:'hidden',timeout:10000});
  await until(()=>pose.phase==='lobby'&&pose.playerXcm===105,'ride 1 restart');
  await wait(520);
  assert.ok(Math.abs(pose.playerYawRad)<0.02,'replay did not re-center the compass');
  facing=66;
  console.log('PASS same ride restart faces the lift without a new motion event');
  await turn(0,90);
  await wait(1100);
  await hall();
  await target.first().waitFor({timeout:5000});
  await wait(300);
  await phone.screenshot({path:dir+'/gaze-call.png'});
  await until(()=>calls()===1,'gaze button');
  await turn(0,90);
  await phone.getByText('Flick left or right · Step into your spot').first().waitFor({timeout:22000});
  await flick('a');
  await phone.getByText('Flick left or right · Press 1').first().waitFor({timeout:14000});
  await wait(800);
  assert.equal(calls(),1);
  console.log('PASS gaze calls lift once, short flick boards');
  await aim(90,25);
  await until(()=>sent.some(x=>x.event==='player_state' && x.y_cm===25),'gaze point sent to cabin');
  await until(()=>pose.playerYcm===25,'validated cabin movement');
  await turn(0,90);
  await wait(600);
  if(process.env.GAZE_FLOOR_KEY){
    // Right-side panel of the 210 cm car. Aim for the bottom-left key.
    await aim(206.3,39.6,103.5);
    await phone.getByText('Floor 1',{exact:true}).first().waitFor({timeout:5000});
  } else await flick('d');
  await until(()=>pose.phase==='riding','floor selection');
  assert.equal(sent.filter(x=>x.pressed_floor===1).length,1);
  assert.deepEqual(errors,[]);
  console.log('PASS live cabin gaze move and floor 1 by',process.env.GAZE_FLOOR_KEY?'gaze':'stick');
  if(process.env.CHECK_NEXT_RIDE){
    await turn(-75,90);
    await phone.getByText('Flick left or right · Step to new ring').first().waitFor({timeout:30000});
    await flick('a');
    await phone.locator('[data-ride-end]').first().waitFor({timeout:50000});
    assert.ok(Math.abs(pose.playerYawRad+75*Math.PI/180)<0.02,'heading changed during normal travel');
    await phone.locator('[data-step="-1"][data-ready="yes"]').first().waitFor({timeout:30000});
    await until(()=>pose.phase==='lobby'&&Math.abs(pose.playerYawRad)<0.02,'automatic next ride heading');
    facing-=75;
    await turn(30,90);
    await until(()=>Math.abs(pose.playerYawRad-Math.PI/6)<0.02,'head tracking after auto-advance');
    console.log('PASS automatic next ride centers the doors and keeps head tracking');
  }
}
run().catch(async e=>{
  console.error(e.message,pose && [pose.phase,pose.playerXcm,pose.playerYcm,pose.playerYawRad,pose.playerPitchRad]);
  if(phone){console.log((await phone.locator('body').innerText()).slice(0,440));await phone.screenshot({path:dir+'/gaze-check.png'}).catch(()=>{});}
  process.exitCode=1;
}).finally(()=>browser?.close());
