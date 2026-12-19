const {chromium,webkit}=require(process.env.PW_MODULE || 'playwright');
const assert=require('node:assert/strict');
const dir=require('node:path').join(__dirname,'..','.vr-local');
let browser,phone,pose,pc;
const mirror=!!process.env.CHECK_MIRROR;
async function run(){
  const conf=await (await fetch('http://127.0.0.1:5173/connect-info')).json();
  browser=process.env.USE_WEBKIT ? await webkit.launch({headless:true}) :
    await chromium.launch({headless:true,executablePath:process.env.CHROME,args:['--enable-unsafe-swiftshader','--no-proxy-server']});
  phone=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true,ignoreHTTPSErrors:true});
  const sent=[],errors=[],seen=[];
  let frame;
  phone.on('pageerror',e=>{errors.push(e.message);console.error(e.stack)});
  phone.on('websocket',ws=>{
    if (ws.url().includes('/ws/session/')) ws.on('framereceived',e=>{
      const f=JSON.parse(String(e.payload));
      if(f.event==='error')errors.push(f.message);
      if(!f.ride_task)return;
      frame=f;
      const key=f.mission+'#'+f.ride_task.index;
      if(seen.at(-1)!==key){seen.push(key);console.log(key,'F'+f.floor,f.ride_task.score);}
    });
    if(ws.url().includes('/ws/relay'))ws.on('framesent',e=>{
      const x=JSON.parse(String(e.payload));
      if(x.type==='device_telemetry')pose=x.telemetry;
    });
    if(ws.url().includes('/ws/session/'))ws.on('framesent',e=>sent.push(JSON.parse(String(e.payload))));
  });
  await phone.addInitScript(checkMix=>{
    const orientation=window.DeviceOrientationEvent || (window.DeviceOrientationEvent=class{});
    Object.defineProperty(orientation,'requestPermission',{configurable:true,value:async()=>'granted'});
    if(!checkMix)return;
    // Observe the Web Audio mix after the game's own mute control. This
    // leaves the speaker route intact and does not record system audio.
    if (!navigator.audioSession) Object.defineProperty(navigator,'audioSession',{value:{type:'auto'}});
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function(...args){
      const result = connect.apply(this,args);
      if (args[0] === this.context.destination && !window.rideAudio) {
        window.audioStartCategory = navigator.audioSession.type;
        window.suspendMix = () => this.context.suspend();
        const analyser = this.context.createAnalyser();
        analyser.fftSize=4096;
        connect.call(this,analyser);
        const samples = new Float32Array(analyser.fftSize);
        window.rideAudio=()=>{
          analyser.getFloatTimeDomainData(samples);
          return {state:analyser.context.state,peak:samples.reduce((v,x)=>Math.max(v,Math.abs(x)),0)};
        };
      }
      return result;
    };
  },!!process.env.CHECK_MIX);
  // Establish the pairing cookie without starting (and immediately cancelling)
  // ride one's catalog request in WebKit.
  const pairing = await phone.request.get(conf.secure);
  assert.ok(pairing.ok(), 'HTTPS pairing');
  await phone.goto(new URL(mirror ? conf.game : conf.game.replace('mission=s1','mission='+(process.env.DELIVERY_ONLY?'delivery':'step')),conf.secure).href,{waitUntil:'domcontentloaded'});
  await phone.getByRole('button',{name:'Enter stereo VR'}).tap();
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
  if (mirror) {
    assert.doesNotMatch(await phone.locator('body').innerText(),/hold .*choose/i);
    await phone.locator('[data-eye]').first().waitFor({state:'attached',timeout:20000});
    pc=await browser.newPage({viewport:{width:1024,height:620}});
    pc.on('pageerror',e=>{errors.push(e.message);console.error('Mirror',e.stack)});
    await pc.goto('http://127.0.0.1:5173/connect?head=1');
    await pc.locator('[data-mirror="vienna_door_hog"][data-painted=true] canvas').waitFor({timeout:30000});
    await phone.bringToFront();
  } else {
    await phone.locator('[data-ride-prompt]').first().waitFor({timeout:20000});
  }
  for(let i=0;i<70;i++){
    await turn(0,90);
    await wait(160);
    if(pose?.mode==='mobile-vr-stereo' && !(await phone.getByText('Waiting for motion').count()))break;
  }
  await wait(600);
  const checkMix = async (audible=true)=>{
    const mix=await phone.evaluate(()=>window.rideAudio?.());
    assert.equal(mix?.state,'running','Web Audio unlocked via phone tap');
    assert.ok(audible ? mix.peak>.0001 : mix.peak<.0001,JSON.stringify({audible,mix}));
    console.log('PASS '+(audible?'audible':'muted')+' Web Audio, peak',mix.peak.toFixed(6));
  };
  if(process.env.CHECK_MIX){
    const settings=()=>phone.evaluate(()=>window.dispatchEvent(Object.assign(
      new Event('touchstart',{cancelable:true,bubbles:true}),{touches:[{},{}]})));
    await checkMix();
    await settings();
    const sound=phone.getByRole('button',{name:/^SFX (ON|OFF)$/});
    await sound.click();
    await wait(850);
    await checkMix(false);
    await sound.click();
    await wait(450);
    await checkMix();
    assert.equal(await phone.evaluate(()=>window.audioStartCategory),'playback');
    await phone.getByRole('button',{name:'TEST SOUND'}).click();
    await settings();
    await phone.evaluate(()=>window.suspendMix());
    await phone.getByRole('button',{name:'Tap to enable sound'}).tap({timeout:5000});
    await wait(450);
    await checkMix();
    console.log('PASS playback category before graph creation, sound test and resume');
  }
  // Read the composited screenshot (WebGL does not preserve its drawing buffer).
  // Sample the upper part away from the prompt, once for each eye or PC view.
  const visibleFrame=async (page,name,eyes=1)=>{
    const data=await page.screenshot({path:dir+'/'+name+'.png'});
    const levels=await page.evaluate(async ({png,eyes})=>{
      const img=new Image();
      img.src='data:image/png;base64,'+png;
      await img.decode();
      const canvas=document.createElement('canvas');
      canvas.width=128; canvas.height=48;
      const ctx=canvas.getContext('2d');
      ctx.drawImage(img,0,img.height*.19,img.width,img.height*.23,0,0,128,48);
      return Array.from({length:eyes},(_,i)=>{
        const pix=ctx.getImageData(128*i/eyes,0,128/eyes,48).data;
        const colors=new Set();
        for(let j=0;j<pix.length;j+=4)colors.add(Math.round(pix[j]/4));
        return colors.size;
      });
    },{png:data.toString('base64'),eyes});
    assert.ok(levels.every(n=>n>6),name+' missing scene '+levels);
  };
  const shot=name=>phone.screenshot({path:dir+'/task-'+name+'.png'});
  const ready=async index=>{
    const p=phone.locator('[data-step="'+index+'"][data-ready=yes]');
    await p.first().waitFor({timeout:24000});
    assert.equal(await p.count(),2);
    assert.doesNotMatch(await p.first().innerText(),/stick|flick|trigger/i);
    await wait(950);
  };
  const act=async i=>{
    await ready(i);
    const task=pose.task;
    if(task.action==='call') await aim(pose.liftType==='large'?194:219,-18.5,102.2);
    else if(task.action==='rotate') await aim(pose.playerXcm,pose.playerYcm+20,102);
    else if(task.action==='press') await aim(pose.liftType==='large'?206.3:236.3,39.6,103.5);
    else await aim(...task.to);
    await until(()=>pose.task && pose.task.index!==i,'gaze on step '+i);
    await turn(0,90);
  };
  if(mirror){
    const cue=async name=>phone.getByText(name).first().waitFor({timeout:48000});
    await cue(/Look at button 1/);
    assert.equal(sent.filter(x=>x.event==='hall_request').length,1);
    assert.ok(pose.playerInCabin);
    assert.doesNotMatch(await phone.locator('body').innerText(),/hold .*choose/i);
    // Head calibration faces the doors from the current position. A slow
    // headset can receive its first sample after it has already boarded.
    const baseline=pose.playerYawRad;
    await turn(35,84);
    await until(()=>Math.cos(pose.playerYawRad-baseline-35*Math.PI/180)>.9998,'relative head turn');
    await pc.waitForFunction(yaw=>Math.abs(Number(document.querySelector('[data-mirror]')?.dataset.yaw)-yaw)<.025,pose.playerYawRad,{timeout:8000});
    await wait(500);
    await visibleFrame(pc,'mirror-1');
    await turn(0,90);
    await wait(650);
    await aim(206.3,39.6,103.5);
    await cue(/Look at your new ring/);
    const to=pose.shiftAssignments.find(a=>a.rider_id==='player').to_xy;
    await aim(...to);
    await until(()=>pose.phase==='riding','shift');
    await turn(0,90);
    await phone.locator('[data-ride-end]').first().waitFor({timeout:48000});
    await pc.getByText(/Ride complete/).waitFor({timeout:8000});
    await ready(-1);
    await pc.locator('[data-mirror="step_out_back"] canvas').waitFor({timeout:8000});
    assert.equal(await pc.locator('canvas').count(),1);
    await visibleFrame(phone,'task-second-auto',2);
    await visibleFrame(pc,'mirror-2');
    assert.deepEqual(errors,[]);
    console.log('PASS entry boarding, yaw, F8 shift, debrief and automatic second ride on both displays');
    if(process.env.CHECK_LOSS){
      assert.ok(await phone.evaluate(()=>{
        const canvas=document.querySelector('canvas');
        const ext=canvas.getContext('webgl2').getExtension('WEBGL_lose_context');
        ext?.loseContext();
        return !!ext;
      }));
      await phone.locator('[data-view-generation="1"] canvas').waitFor({timeout:12000});
      await wait(1300);
      await turn(0,90);
      await ready(-1);
      await visibleFrame(phone,'task-second-restored',2);
      assert.equal(pose.scenarioId,'step_out_back');
      console.log('PASS WebGL eviction keeps session and task');
    }
    await pc.getByRole('button',{name:'Show QR'}).click();
    await pc.getByText('Scan with your iPhone').waitFor({timeout:7000});
    await pc.getByRole('button',{name:'Return to live view'}).click();
    await pc.locator('[data-mirror="step_out_back"][data-painted=true] canvas').waitFor();
    await phone.bringToFront();
  }
  if(!process.env.DELIVERY_ONLY){
    await act(-1);
    await ready(1);
    assert.equal(frame.riders.filter(r=>r.id!=='player' && r.y_cm>=0).length,7);
    await shot('seven-at-door');
    await aim(105,52);
    await phone.locator('[data-gaze-target]').first().waitFor({timeout:7500});
    await shot('board');
    await until(()=>frame?.ride_task.index===2,'gaze on boarding ring');
    await turn(0,90);
    await ready(2);
    await shot('seven-inside');
    if(pc)await visibleFrame(pc,'mirror-inside');
    await aim(206.3,39.6,103.5);
    await until(()=>frame?.ride_task.index===3,'gaze on floor 1');
    await turn(0,90);
    await ready(4);
    if(process.env.CHECK_MIX)await checkMix();
    await wait(1300);
    assert.equal(frame.ride_task.index,4);
    await act(4);
    await act(5);
    await until(()=>frame.ride_task.index===6,'first rider exits');
    await turn(-36,74);
    await wait(1300);
    const exits=phone.locator('[data-action=exit]');
    assert.equal(await exits.count(),2);
    assert.equal(await exits.locator('[data-stick-cue]').count(),0);
    await shot('exit');
    await turn(0,90);
    await act(8);
    await act(10);
    await until(()=>frame.ride_task.index===11,'stroller');
    await turn(-130,67);
    await wait(2100);
    await shot('stroller');
    await turn(0,90);
    await phone.locator('[data-ride-end]').first().waitFor({timeout:19000});
    assert.deepEqual(frame.telemetry.events.map(r=>r.result),['exited','exited','boarded']);
    assert.equal(frame.ride_task.bumps,0);
    await shot('step-done');
    await ready(-1);
    assert.ok(seen.includes('step_out_back#13'));
    console.log('PASS Step Out, Step Back and automatic advance');
  }
  await act(-1);
  await ready(1);
  assert.equal(frame.riders.filter(r=>r.id!=='player' && r.y_cm>=0).length,6);
  await shot('six-at-door');
  await turn(0,24);
  await phone.locator('[data-gaze-target]').first().waitFor({timeout:7000});
  await shot('rotate');
  await until(()=>frame.ride_task.index===2,'gaze to turn model');
  await turn(0,90);
  await ready(2);
  await shot('six-turned');
  if(pc)await visibleFrame(pc,'mirror-delivery');
  await turn(0,62);
  await wait(390);
  await shot('carry');
  await turn(0,90);
  await wait(1000);
  if(frame.ride_task.index===2)await act(2);
  await act(3);
  await act(5);
  if(process.env.CHECK_MIX)await checkMix();
  await act(6);
  await until(()=>frame.ride_task.index===7,'aisle');
  await turn(179,59);
  await wait(1200);
  await shot('aisle');
  await turn(0,90);
  await act(9);
  await until(()=>frame.ride_task.index===10,'suitcase');
  await turn(-153,68);
  await wait(3000);
  await shot('case');
  await turn(0,90);
  await act(12);
  await act(13);
  await phone.locator('[data-ride-end]').first().waitFor({timeout:24000});
  assert.ok(sent.some(e=>e.ride_step===13 && e.x_cm===120 && e.y_cm===115),'cleared the jamb via centre aisle');
  assert.deepEqual(frame.telemetry.events.map(r=>r.result),['exited','boarded']);
  assert.equal(frame.ride_task.turns,3);
  assert.equal(frame.ride_task.bumps,0);
  assert.equal(frame.riders.find(r=>r.id==='player').y_cm,-112);
  await shot('delivered');
  await phone.getByText(/Next in .*Clear Standby/).first().waitFor();
  await phone.locator('[data-ride-end]').first().waitFor({state:'hidden',timeout:17000});
  await wait(1900);
  await aim(pose.liftType==='standard'?159:194,-18.5,102.2);
  await until(()=>sent.filter(x=>x.event==='hall_request').at(-1)?.mission==='s1_no_intervention','next original ride');
  assert.deepEqual(errors,[]);
  console.log('PASS The Fragile Delivery, 3 rotations, no bumps, F1 exit and auto-start Clear Standby');
}
run().catch(async e=>{
  console.error(e.stack); if(pc)await pc.screenshot({path:dir+'/mirror-fail.png'}).catch(()=>{});
  if(phone){
    console.log((await phone.locator('body').innerText()).slice(0,500),pose?.playerXcm,pose?.playerYcm,pose?.playerYawRad);
    await phone.screenshot({path:dir+'/task-fail.png'});
  }
  process.exitCode=1;
}).finally(()=>browser?.close());
