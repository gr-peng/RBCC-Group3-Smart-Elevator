const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const base='http://127.0.0.1:5173';
let browser;
async function run(){
  const conf=await (await fetch(base+'/connect-info')).json();
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROME,args:['--enable-unsafe-swiftshader','--no-proxy-server']});
  const pc=await browser.newPage({viewport:{width:1280,height:800}});
  const phone=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
  let room,pose;
  pc.on('websocket',w=>w.on('framesent',e=>{
    const msg=JSON.parse(String(e.payload));
    if(msg.role==='laptop')room=msg.room;
  }));
  phone.on('websocket',w=>{
    if(w.url().includes('/ws/relay'))w.on('framesent',e=>{
      const data=JSON.parse(String(e.payload));
      if(data.type==='device_telemetry')pose=data.telemetry;
    });
  });
  await pc.goto(base+'/connect?keys=1');
  await pc.getByText('Play on iPhone').waitFor({timeout:15000});
  assert.equal(room,undefined);
  assert.equal(await pc.getByText('Use Enter or Space on this PC').count(),0);
  assert.ok((await phone.request.get(conf.preview)).ok());
  await phone.goto(new URL(conf.game.replace('mission=s1','mission=clear'),conf.preview).href);
  const enter=phone.getByRole('button',{name:'Enter stereo VR'});
  await enter.waitFor();
  await pc.keyboard.press('Enter');
  await enter.tap();
  await phone.getByText(/Look at the call button/).first().waitFor();
  await phone.keyboard.press('Enter');
  await pc.keyboard.press('Space');
  await phone.waitForTimeout(1400);
  assert.equal(pose.phase,'lobby');
  console.log('PASS legacy keyboard pairing cannot confirm VR actions');
}
run().catch(e=>{console.error(e.message,e.cause?.code);process.exitCode=1;}).finally(()=>browser?.close());
