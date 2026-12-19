const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const origin='http://127.0.0.1:5173';
let browser;
async function run(){
 const conf=await(await fetch(origin+'/connect-info')).json();
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROME,args:['--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader','--no-proxy-server']});
 const desktop=await browser.newPage(), phone=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true,ignoreHTTPSErrors:true});
 let room;
 desktop.on('websocket',ws=>ws.on('framesent',e=>{const msg=JSON.parse(e.payload); if(msg.role==='laptop')room=msg.room;}));
 await desktop.goto(origin+'/controller');
 await desktop.getByText('Waiting for phone').waitFor({timeout:15000});
 assert.match(room,/^[a-f0-9]{32}$/);
 // The short-lived CA is independently validated by Python. No trust store modifications.
 await phone.addInitScript(()=>{Object.defineProperty(DeviceOrientationEvent,'requestPermission',{configurable:true,value:async()=>{window.motionRequested=true;return 'granted'}})});
 assert.ok((await phone.request.get(conf.secure)).ok());
 await phone.goto(new URL(conf.game.replace('mission=s1','mission=clear')+'#pad='+room,conf.secure).href);
 await phone.getByRole('button',{name:'Enter stereo VR'}).tap();
 await phone.getByText(/Look at the call button/).first().waitFor();
 assert.ok(await phone.evaluate(()=>window.motionRequested));
 await desktop.keyboard.press('Enter');
 await phone.waitForTimeout(1200);
 assert.equal(await desktop.getByText('Phone linked').count(),0);
 assert.equal(await phone.getByText(/Look at the call button/).count(),2);
 console.log('PASS legacy controller URL does not pair with gaze-only VR');
}
run().catch(e=>{console.error(e.message);process.exitCode=1;}).finally(()=>browser?.close());
