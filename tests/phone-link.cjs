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
 await desktop.getByText('Phone linked').waitFor({timeout:20000});
 await phone.locator('[data-stick-status]').waitFor({timeout:18000});
 await desktop.keyboard.press('Enter');
 await desktop.getByRole('button',{name:'Enable laptop controls',exact:true}).click();
 await phone.touchscreen.tap(120,180);
 await phone.getByText('Flick left or right · Call lift').first().waitFor({timeout:12000});
 assert.ok(await phone.evaluate(()=>window.motionRequested));
 await phone.evaluate(()=>window.dispatchEvent(new DeviceOrientationEvent('deviceorientation',{alpha:21,beta:72,gamma:2})));
 await phone.keyboard.press('s');
 await phone.getByText('Forward ↑').first().waitFor({timeout:5000});
 await phone.keyboard.press('c');
 await phone.getByText('Forward ↑').first().waitFor({state:'hidden',timeout:5000});
 await desktop.keyboard.press('Enter');
 await phone.getByText('Flick left or right · Step into your spot').first().waitFor({timeout:25000});
 console.log('PASS: laptop Enter -> WSS phone -> FastAPI, simulated motion permission and orientation.');
}
run().catch(e=>{console.error(e.message);process.exitCode=1;}).finally(()=>browser?.close());
