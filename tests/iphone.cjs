const { chromium,webkit } = require(process.env.PW_MODULE || 'playwright');
const assert=require('node:assert/strict');
const base='http://127.0.0.1:5173';
const dir=require('node:path').join(__dirname,'..','.vr-local');
let browser,phone;
async function main(){
  const c=await (await fetch(base+'/connect-info')).json();
  assert.equal((await fetch('http://'+c.ip+':5173/vr')).status,403);
  assert.equal((await fetch('http://'+c.ip+':5173/connect-info')).status,403);
  browser=process.env.USE_WEBKIT ? await webkit.launch({headless:true}) :
    await chromium.launch({executablePath:process.env.CHROME,headless:true,args:['--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader','--no-proxy-server']});
  const pc=await browser.newPage({viewport:{width:1280,height:800}});
  pc.on('pageerror',e=>console.error('PC',e.message));
  await pc.goto(base+'/connect');
  await pc.getByText('Play on iPhone').waitFor({timeout:20000});
  await pc.screenshot({path:dir+'/pc.png'});
  await pc.goto(base+'/connect?head=1');
  await pc.getByText(/SHA-256 · expires/).waitFor({timeout:15000});
  await pc.close();
  phone=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true});
  phone.on('pageerror',e=>console.error('Page error',e.message));
  phone.on('response',r=>{if(!r.ok() && r.status()>=400)console.log(r.status(),new URL(r.url()).pathname)});
  phone.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,240))});
  let riding=false,shift=false,done=false,latest='',sent=[],pose,me;
  phone.on('websocket',w=>{
    if(w.url().includes('/ws/relay')) w.on('framesent',e=>{
      const data=JSON.parse(String(e.payload));
      if(data.type==='device_telemetry')pose=data.telemetry;
    });
    if(!w.url().includes('/ws/session/'))return;
    w.on('framesent',e=>{let x=JSON.parse(String(e.payload));sent.push(x); console.log('Input',x.event,x.x_cm,x.y_cm,x.pressed_floor,x.mission)});
    w.on('framereceived',e=>{
      let x=JSON.parse(String(e.payload));if(x.event==='error')console.log('Backend', x);
      me=x.riders?.find(r=>r.id==='player');
      if(x.phase+' '+x.floor!==latest)console.log('Stage',latest=x.phase+' '+x.floor);
      if(x.phase==='travel')riding=true;
      if(x.floor===8 && x.shift_assignments?.some(a=>a.rider_id==='player'))shift=true;
      if(x.phase==='arrived' && x.floor===1)done=true;
    });
  });
  await phone.goto(c.preview,{waitUntil:'domcontentloaded'});
  const test=phone.locator('[data-stick-status]');
  await test.waitFor({timeout:30000});
  const settings=()=>phone.evaluate(()=>{
    const event=Object.assign(new Event('touchstart',{cancelable:true,bubbles:true}),{touches:[{},{}]});
    window.dispatchEvent(event);
    if(!event.defaultPrevented)throw Error('Two-finger touch was not handled');
  });
  await settings();
  await phone.locator('a[href="/Space-Matters.cer"]').waitFor({timeout:6000});
  await settings();
  await test.waitFor({timeout:6000});
  await phone.keyboard.press('s');
  await phone.getByText('Forward ↑',{exact:true}).waitFor({timeout:5000});
  await phone.keyboard.press('c');
  await phone.getByText('Centered · Stopped',{exact:true}).waitFor({timeout:5000});
  await phone.screenshot({path:dir+'/phone.png'});
  await phone.setViewportSize({width:844,height:390});
  await phone.keyboard.press('a');
  const action=phone.locator('[data-remote-scene][aria-label="Confirm ride action"]');
  for(const cue of ['Call lift','Step into your spot','Press 1','Step to new ring']){
    let prompt=phone.getByText('Flick left or right · '+cue,{exact:true});
    await prompt.first().waitFor({timeout:45000});
    assert.equal(await prompt.count(),2);
    const bounds=await phone.locator('[data-eye]').evaluateAll(nodes=>nodes.map(node=>{
      const r=node.getBoundingClientRect();
      return [(r.x+r.width/2)/innerWidth,(r.y+r.height/2)/innerHeight];
    }));
    assert.equal(bounds.length,2);
    bounds.forEach(([x,y],i)=>{assert.ok(Math.abs(y-.5)<.01);assert.ok(Math.abs(x-(i===0?.25:.75))<.01)});
    assert.ok(!/[\u4e00-\u9fff]/.test(await phone.locator('body').innerText()));
    console.log('Two-eye prompt',cue);
    await phone.waitForTimeout(650);
    if(cue==='Call lift'){
      await phone.keyboard.press('a');
      await phone.waitForTimeout(400);
      assert.ok(await prompt.first().isVisible());
      await phone.keyboard.press('c');
      await settings();
      await phone.getByRole('button',{name:'RECENTER',exact:true}).waitFor({timeout:6000});
      const sound = phone.getByRole('button',{name:/^SFX (ON|OFF)$/});
      const before = await sound.getAttribute('aria-pressed');
      await sound.click();
      assert.notEqual(await sound.getAttribute('aria-pressed'),before);
      await sound.click();
      assert.equal(await sound.getAttribute('aria-pressed'),before);
      console.log('PASS elevator sound toggle alongside VR controls');
      const wider = phone.getByRole('button',{name:'FOV +',exact:true});
      const narrower = phone.getByRole('button',{name:'FOV −',exact:true});
      await phone.getByText('116°',{exact:true}).waitFor({timeout:4000});
      for (let i=0;i<4;i++) await wider.click();
      assert.deepEqual(await phone.evaluate(()=>[localStorage.getItem('sm.vr.fov'),localStorage.getItem('sm.vr.lens')]),['128','0.28']);
      for (let i=0;i<3;i++) await narrower.click();
      assert.equal(await phone.evaluate(()=>localStorage.getItem('sm.vr.fov')),'116');
      console.log('FOV 116 to 128 and back, lens unchanged');
      await settings();
      await action.waitFor({timeout:6000});
      assert.ok(pose);
      const {playerYawRad,playerYcm}=pose;
      await phone.keyboard.press('s');
      await phone.waitForTimeout(850);
      await phone.keyboard.press('d');
      await phone.keyboard.press('c');
      await phone.waitForTimeout(550);
      assert.ok(pose.playerYcm>playerYcm);
      assert.equal(pose.playerYawRad,playerYawRad);
      const stopped=pose.playerYcm;
      await phone.waitForTimeout(450);
      assert.equal(pose.playerYcm,stopped);
      assert.equal(pose.phase,'lobby');
      console.log('Walk in lobby, stopped, yaw unchanged',playerYcm,stopped,pose.playerYawRad);
    }
    if(cue==='Press 1'){
      const x=me.x_cm,y=me.y_cm;
      await phone.keyboard.press('w');
      await phone.waitForTimeout(360);
      await phone.keyboard.press('c');
      await phone.waitForTimeout(550);
      assert.equal(me.x_cm,x);
      assert.ok(me.y_cm<y);
      console.log('Server accepted backward walking in cabin',y,me.y_cm);
    }
    if(cue==='Call lift'||cue==='Step to new ring')await phone.screenshot({path:dir+(cue==='Call lift'?'/stereo.png':'/shift.png')});
    await phone.keyboard.press(['Call lift','Press 1','Ride again'].includes(cue)?'d':'a');
    await phone.keyboard.press('c');
  }
  await phone.locator('[data-ride-end]').first().waitFor({timeout:45000});
  await phone.screenshot({path:dir+'/debrief.png'});
  const endAt=Date.now();
  assert.equal(await phone.getByText(/Next in .*Clear Standby/).count(),2);
  await phone.getByText('Flick left or right · Call lift',{exact:true}).first().waitFor({timeout:25000});
  assert.ok(Date.now()-endAt>8000);
  await phone.keyboard.press('a');
  await phone.keyboard.press('c');
  await phone.waitForTimeout(950);
  assert.equal(sent.filter(x=>x.event==='hall_request').at(-1).mission,'s1_no_intervention');
  assert.ok(shift && done && riding);
  assert.ok(sent.filter(x=>x.event==='player_state').length>=3);
  console.log('PASS: centered prompts, boarding, floor 1, F8 shift, auto-advance to second ride');
}
main().catch(async e=>{console.error(e); if(phone){console.log((await phone.locator('body').innerText()).slice(0,450));await phone.screenshot({path:dir+'/error.png'}).catch(()=>{});}process.exitCode=1;}).finally(async()=>{await browser?.close()});
