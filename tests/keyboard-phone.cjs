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
  await pc.getByText('Scan this code to link the keyboard').waitFor({timeout:15000});
  assert.match(room,/^[a-f0-9]{32}$/);
  assert.ok((await phone.request.get(conf.preview)).ok());
  await phone.goto(new URL(conf.game.replace('mission=s1','mission=clear')+'#pad='+room,conf.preview).href);
  await phone.getByText(/Keyboard linked/).waitFor({timeout:20000});
  await pc.getByText(/Keyboard linked/).waitFor({timeout:5000});
  await pc.keyboard.press('Enter');
  await phone.getByText('Flick left or right · Call lift').first().waitFor({timeout:15000});
  await phone.waitForTimeout(1500);
  const y=pose.playerYcm;
  await phone.keyboard.press('s');
  await phone.getByText('Forward ↑').first().waitFor({timeout:6500});
  await phone.waitForTimeout(700);
  await phone.keyboard.press('c');
  await phone.waitForTimeout(550);
  assert.ok(pose.playerYcm>y);
  const stopped=pose.playerYcm;
  await pc.keyboard.press('Space');
  await phone.getByText('Flick left or right · Step into your spot').first().waitFor({timeout:25000});
  assert.equal(pose.playerYcm,stopped);
  await pc.getByRole('button',{name:'Show QR'}).click();
  await pc.getByText('Keyboard linked · 2 sent').waitFor({timeout:5000});
  console.log('PASS laptop Enter launched VR, phone S/C moved and stopped, laptop Space called lift',y,stopped);
}
run().catch(e=>{console.error(e.message,e.cause?.code);process.exitCode=1;}).finally(()=>browser?.close());
